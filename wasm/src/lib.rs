//! CubeTag payload framing and the WebAssembly interface.
//!
//! A CubeTag carries one EgCyclic `EG(2, 2^5)` codeword: 1023 bits, of which 781 carry data.
//! The 781 data bits hold, least significant bit first:
//!
//! | bits | field |
//! | --- | --- |
//! | 8 | payload length in bytes (0..=94) |
//! | 16 | CRC-16/CCITT of the payload, so a wrong decode is reported instead of returned |
//! | 8 × len | payload |
//! | rest | zero |
//!
//! Smudges are decoded as erasures (bits whose values are unknown): see [`fill_erasures`]. That
//! step lives here, not in ecc-hypercube, because it is specific to this demo.
//!
//! The module exports a plain C ABI (no wasm-bindgen): JavaScript writes into the input buffer,
//! calls a function and reads the output buffer.

use ecc_hypercube::EgCyclic;
use std::sync::OnceLock;

pub const N: usize = 1023;
pub const K: usize = 781;
pub const MAX_PAYLOAD: usize = (K - 24) / 8; // 94 bytes

fn code() -> &'static EgCyclic {
    static CODE: OnceLock<EgCyclic> = OnceLock::new();
    CODE.get_or_init(|| EgCyclic::new(5).expect("s = 5 is supported"))
}

/// Offsets of the base affine line of EG(2, 2^5): line `l` is the 32 bits `(l + d) % N`, and
/// every codeword has even parity on every line. Built the same way as in `EgCyclic::new`: bit `i`
/// is the point `alpha^i` of GF(2^10), and the base line is the points `1 + c * alpha` for `c` in
/// the subfield GF(2^5), stored as their logs.
fn line_offsets() -> &'static [usize; 32] {
    static D: OnceLock<[usize; 32]> = OnceLock::new();
    D.get_or_init(|| {
        const M: u32 = 10;
        const POLY: usize = 0b100_0000_1001; // x^10 + x^3 + 1
        let (n, q) = (N, 32usize);
        let mut els = vec![0usize; n];
        let mut log = vec![0usize; n + 1];
        let mut x = 1usize;
        for (i, slot) in els.iter_mut().enumerate() {
            *slot = x;
            log[x] = i;
            x <<= 1;
            if x & (1 << M) != 0 {
                x ^= POLY;
            }
        }
        let mut d = [0usize; 32];
        for (i, slot) in d.iter_mut().enumerate() {
            let c = if i == 0 { 0 } else { els[(i - 1) * (q + 1)] }; // subfield element
            let pt = if c == 0 { 1 } else { 1 ^ els[(log[c] + 1) % n] }; // 1 + c * alpha
            *slot = log[pt];
        }
        d
    })
}

/// Fills erased bits by majority votes. A line whose only unknown bit is `c` predicts `c`: the
/// value that makes the line's parity even. Each round, every unknown bit takes the majority of
/// the predictions from its 32 lines, and bits with a strict majority are filled, which can leave
/// more lines with a single unknown. Rounds repeat until nothing changes; bits no line reaches
/// stay as received. The ordinary decoder then fixes any wrong bits that remain.
pub fn fill_erasures(received: &[bool], erased: &[bool]) -> Vec<bool> {
    let d = line_offsets();
    let mut word: Vec<bool> = received.iter().zip(erased).map(|(&b, &e)| b && !e).collect();
    let mut unknown = erased.to_vec();
    let mut cnt = vec![0u8; N];
    let mut par = vec![false; N];
    for l in 0..N {
        for &dj in d {
            let c = (l + dj) % N;
            cnt[l] += unknown[c] as u8;
            par[l] ^= word[c] && !unknown[c];
        }
    }
    let lines_of = |c: usize| d.iter().map(move |&dj| (c + N - dj) % N);
    loop {
        let mut fills = Vec::new();
        for c in (0..N).filter(|&c| unknown[c]) {
            let (mut ones, mut votes) = (0, 0);
            for l in lines_of(c) {
                if cnt[l] == 1 {
                    votes += 1;
                    ones += par[l] as usize;
                }
            }
            if votes > 0 && 2 * ones != votes {
                fills.push((c, 2 * ones > votes));
            }
        }
        if fills.is_empty() {
            break;
        }
        for (c, v) in fills {
            word[c] = v;
            unknown[c] = false;
            for l in lines_of(c) {
                cnt[l] -= 1;
                par[l] ^= v;
            }
        }
    }
    for c in 0..N {
        if unknown[c] {
            word[c] = received[c];
        }
    }
    word
}

pub fn crc16(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &b in data {
        crc ^= (b as u16) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 { (crc << 1) ^ 0x1021 } else { crc << 1 };
        }
    }
    crc
}

/// Payload bytes to the 1023 codeword bits (parity first, then the 781 message bits).
pub fn encode(payload: &[u8]) -> Option<Vec<bool>> {
    if payload.len() > MAX_PAYLOAD {
        return None;
    }
    let crc = crc16(payload);
    let mut bytes = vec![payload.len() as u8, crc as u8, (crc >> 8) as u8];
    bytes.extend_from_slice(payload);
    let mut msg = vec![false; K];
    for (i, b) in bytes.iter().enumerate() {
        for j in 0..8 {
            msg[8 * i + j] = (b >> j) & 1 != 0;
        }
    }
    code().encode(&msg).ok()
}

#[derive(Debug, PartialEq, Eq)]
pub enum Decoded {
    Ok { payload: Vec<u8>, flips: usize },
    /// The decoder found no codeword close enough.
    Failed,
    /// The decoder settled on a codeword whose length or CRC is wrong.
    Rejected,
}

pub fn decode(received: &[bool]) -> Decoded {
    decode_with_erasures(received, &[false; N])
}

/// Like [`decode`], with `erased[i] == true` marking bits whose values are unknown (for example
/// modules under a smudge).
pub fn decode_with_erasures(received: &[bool], erased: &[bool]) -> Decoded {
    if received.len() != N || erased.len() != N {
        return Decoded::Failed;
    }
    let any = erased.iter().any(|&e| e);
    let filled = if any { fill_erasures(received, erased) } else { received.to_vec() };
    let Ok(mut dec) = code().decode(&filled) else { return Decoded::Failed };
    if !dec.converged {
        return Decoded::Failed;
    }
    // report only the known bits that were corrected
    dec.flips = (0..N).filter(|&i| !erased[i] && dec.codeword[i] != received[i]).count();
    let byte = |i: usize| (0..8).fold(0u8, |acc, j| acc | (dec.message[8 * i + j] as u8) << j);
    let len = byte(0) as usize;
    if len > MAX_PAYLOAD {
        return Decoded::Rejected;
    }
    let crc = byte(1) as u16 | (byte(2) as u16) << 8;
    let payload: Vec<u8> = (0..len).map(|i| byte(3 + i)).collect();
    if crc16(&payload) != crc {
        return Decoded::Rejected;
    }
    Decoded::Ok { payload, flips: dec.flips }
}

// ---------- WebAssembly C ABI ----------

struct Buf(std::cell::UnsafeCell<[u8; 4096]>);
// SAFETY: WebAssembly here is single-threaded; buffers are only touched from exported calls.
unsafe impl Sync for Buf {}
static IN: Buf = Buf(std::cell::UnsafeCell::new([0; 4096]));
static OUT: Buf = Buf(std::cell::UnsafeCell::new([0; 4096]));
static mut FLIPS: i32 = 0;

#[no_mangle]
pub extern "C" fn ct_in_ptr() -> *mut u8 {
    IN.0.get() as *mut u8
}

#[no_mangle]
pub extern "C" fn ct_out_ptr() -> *mut u8 {
    OUT.0.get() as *mut u8
}

#[no_mangle]
pub extern "C" fn ct_capacity() -> i32 {
    MAX_PAYLOAD as i32
}

/// Encodes `len` payload bytes from the input buffer; writes 1023 bytes (0 or 1) to the output
/// buffer. Returns 1023, or -1 if the payload is too long.
#[no_mangle]
pub extern "C" fn ct_encode(len: i32) -> i32 {
    let (inp, out) = unsafe { (&*IN.0.get(), &mut *OUT.0.get()) };
    let len = len.max(0) as usize;
    match encode(&inp[..len.min(4096)]) {
        Some(bits) => {
            for (o, b) in out.iter_mut().zip(bits) {
                *o = b as u8;
            }
            N as i32
        }
        None => -1,
    }
}

/// Decodes 1023 bytes (0 or 1) from the input buffer, followed by 1023 erasure flags (non-zero =
/// unknown). On success writes the payload to the output buffer and returns its length; returns
/// -1 if decoding failed, -2 if it was rejected.
#[no_mangle]
pub extern "C" fn ct_decode() -> i32 {
    let (inp, out) = unsafe { (&*IN.0.get(), &mut *OUT.0.get()) };
    let rx: Vec<bool> = inp[..N].iter().map(|&b| b != 0).collect();
    let erased: Vec<bool> = inp[N..2 * N].iter().map(|&b| b != 0).collect();
    match decode_with_erasures(&rx, &erased) {
        Decoded::Ok { payload, flips } => {
            out[..payload.len()].copy_from_slice(&payload);
            unsafe { FLIPS = flips as i32 };
            payload.len() as i32
        }
        Decoded::Failed => -1,
        Decoded::Rejected => -2,
    }
}

/// Bits corrected by the last successful `ct_decode`.
#[no_mangle]
pub extern "C" fn ct_flips() -> i32 {
    unsafe { FLIPS }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_with_flips() {
        let msg = b"https://example.com/cubetag?id=12345";
        let mut bits = encode(msg).unwrap();
        for i in (0..N).step_by(37) {
            bits[i] ^= true; // 28 flips, past the guaranteed 16
        }
        assert_eq!(decode(&bits), Decoded::Ok { payload: msg.to_vec(), flips: 28 });
    }

    #[test]
    fn smudge_as_erasures() {
        let msg = b"https://example.com/cubetag?id=12345";
        let bits = encode(msg).unwrap();
        // 100 consecutive bits wiped to 1, plus 6 flips elsewhere: far past 16 flips
        let mut rx = bits.clone();
        let mut erased = vec![false; N];
        for i in 200..300 {
            rx[i] = true;
            erased[i] = true;
        }
        for i in [10, 400, 555, 700, 850, 1000] {
            rx[i] ^= true;
        }
        assert_eq!(decode(&rx), Decoded::Failed);
        assert!(matches!(decode_with_erasures(&rx, &erased), Decoded::Ok { ref payload, flips: 6 } if payload == msg));
    }

    #[test]
    fn lines_are_parity_checks() {
        let d = line_offsets();
        let mut distinct = d.to_vec();
        distinct.sort_unstable();
        distinct.dedup();
        assert_eq!(distinct.len(), 32);
        for msg in [&b"line check"[..], b"https://example.com/cubetag?id=12345"] {
            let bits = encode(msg).unwrap();
            for l in 0..N {
                let parity = d.iter().fold(false, |p, &dj| p ^ bits[(l + dj) % N]);
                assert!(!parity, "line {l} has odd parity");
            }
        }
    }

    #[test]
    fn too_long() {
        assert!(encode(&[0u8; MAX_PAYLOAD + 1]).is_none());
        assert!(encode(&[7u8; MAX_PAYLOAD]).is_some());
    }
}
