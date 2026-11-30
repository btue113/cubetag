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
    let Ok(dec) = code().decode(received) else { return Decoded::Failed };
    if !dec.converged {
        return Decoded::Failed;
    }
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

/// Decodes 1023 bytes (0 or 1) from the input buffer. On success writes the payload to the
/// output buffer and returns its length; returns -1 if decoding failed, -2 if it was rejected.
#[no_mangle]
pub extern "C" fn ct_decode() -> i32 {
    let (inp, out) = unsafe { (&*IN.0.get(), &mut *OUT.0.get()) };
    let rx: Vec<bool> = inp[..N].iter().map(|&b| b != 0).collect();
    match decode(&rx) {
        Decoded::Ok { payload, flips } => {
            out[..payload.len()].copy_from_slice(&payload);
            unsafe { FLIPS = flips as i32 };
            payload.len() as i32
        }
        Decoded::Failed => -1,
        Decoded::Rejected => -2,
    }
}

// ---------- Reed–Solomon for the QR comparison (crate `reed-solomon` 0.2.1) ----------

/// Decodes one QR Reed–Solomon block: `n` bytes (data then parity, as in the QR standard) at the
/// start of the input buffer, followed by `n_erase` erasure positions (one byte each). Writes the
/// corrected block to the output buffer. Returns the number of errors fixed outside the erasures,
/// or -1 if the block cannot be decoded with `2 * errors + erasures <= nsym - margin`.
#[no_mangle]
pub extern "C" fn rs_decode(n: i32, nsym: i32, n_erase: i32, margin: i32) -> i32 {
    let (inp, out) = unsafe { (&*IN.0.get(), &mut *OUT.0.get()) };
    let (n, nsym, f) = (n as usize, nsym as usize, n_erase.max(0) as usize);
    if n == 0 || n > 255 || nsym == 0 || nsym >= n || f + (margin.max(0) as usize) > nsym || n + f > 4096 {
        return -1;
    }
    let block = &inp[..n];
    let erase = &inp[n..n + f];
    if erase.iter().any(|&p| p as usize >= n) {
        return -1;
    }
    let Ok(fixed) = reed_solomon::Decoder::new(nsym).correct(block, Some(erase)) else { return -1 };
    let fixed: &[u8] = &fixed[..];
    // errors = changed bytes outside the erasures; enforce the reserve of `margin` parity bytes
    let errors = (0..n).filter(|&i| !erase.contains(&(i as u8)) && fixed[i] != block[i]).count();
    if 2 * errors + f + margin.max(0) as usize > nsym {
        return -1;
    }
    out[..n].copy_from_slice(fixed);
    errors as i32
}

/// Encodes `k` data bytes from the input buffer with `nsym` parity bytes (for tests).
#[no_mangle]
pub extern "C" fn rs_encode(k: i32, nsym: i32) -> i32 {
    let (inp, out) = unsafe { (&*IN.0.get(), &mut *OUT.0.get()) };
    let (k, nsym) = (k as usize, nsym as usize);
    if k + nsym > 255 || nsym == 0 {
        return -1;
    }
    let enc = reed_solomon::Encoder::new(nsym).encode(&inp[..k]);
    let enc: &[u8] = &enc[..];
    out[..enc.len()].copy_from_slice(enc);
    enc.len() as i32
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
    fn too_long() {
        assert!(encode(&[0u8; MAX_PAYLOAD + 1]).is_none());
        assert!(encode(&[7u8; MAX_PAYLOAD]).is_some());
    }
}
