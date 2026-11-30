# CubeTag

A QR-like 2D code protected by a code from the hypercube, the cyclic Euclidean-geometry code
EG(2, 2⁵) from [ecc-hypercube](https://github.com/btue113/ECC-HyperCube), decoded in the browser.

The repo is a **damage lab**: the same text is drawn as a standard QR code and as a CubeTag. Both get
exactly the same spots, scratches or smudge, and each is read back from the damaged pixels. The QR code
is read two ways: by [jsQR](https://github.com/cozmo/jsQR), and by an erasure decoder built on the
[`reed-solomon`](https://github.com/mersinvald/reed-solomon-rs) Rust crate. The CubeTag is read by
ecc-hypercube's EgCyclic decoder. Both decoders run as one 77 KB (29 KB gzipped) WebAssembly module.
No server, no build step, no framework.

```sh
npm run serve        # then open http://localhost:8137
```

## The symbol

| | CubeTag | QR code |
| --- | --- | --- |
| Error-correcting code | EgCyclic (1023, 781), majority-vote decoding | Reed–Solomon over bytes |
| Size for the 79-byte test text | 34 × 34 = 1156 modules, always | v5-L/M 37 × 37 = 1369; v7-Q 45 × 45 = 2025 |
| Payload | up to 94 bytes, with a CRC-16 that rejects a wrong decode | depends on version and level |
| Finding the symbol | a solid one-module frame | three finder squares, timing, alignment |

The 1023 codeword bits fill a 32 × 32 data area in a fixed shuffled order, so a scratch or a group of
spots lands on bits scattered over the whole codeword.

## The two QR decoders

- **jsQR 1.4.0**, a widely used JavaScript reader. It finds the symbol itself and corrects errors only.
- **The erasure decoder** (`web/qrrs.js`). It is told where the symbol is, its level and its mask,
  and samples each module's grey level. A byte is as reliable as its least certain module. Each
  Reed–Solomon block is decoded as usual first. If that fails, it is decoded again with the 2, 4, 6, …
  least reliable bytes marked as erasures (Forney's generalized minimum distance decoding), and the
  first success is taken. A block with *p* parity bytes fixes *e* errors and *f* erasures whenever
  2*e* + *f* ≤ *p*, so well-chosen erasures nearly double what it repairs. The Reed–Solomon decoding
  itself is the `reed-solomon` crate 0.2.1, which uses QR's field and generator. When it guesses
  erasures, the decoder keeps 2 parity bytes per block unused, because without that reserve it
  returned wrong text in up to half of the runs at heavy damage. With it, it returned no wrong text in any run.

The CubeTag decoder gets no such help: it rounds every module to black or white.

## Results

Success rate over 200 damage patterns per level, 79-byte text, both symbols drawn at 6 pixels per
module. Reproduce with `npm run sweep -- <kind> 200 <level> [spare]`, and print these tables with
`node bench/tables.mjs`; the CSVs are in [`bench/results`](bench/results).

### Headline: settings that favour the QR code

Every difference we could not remove goes QR's way. The main opponent is QR level **M**, the closest
QR code in size, read by the erasure decoder:

| | CubeTag | QR-M | Favours |
| --- | --- | --- | --- |
| Payload | 79 bytes | 79 bytes | even |
| Module size, damage size | same, in module units | same | even |
| Error correction | 24% of the bits are parity | 36% of the bytes are parity | QR |
| Symbol area | 34 × 34 = 1156 modules | v5 37 × 37 = 1369 modules (18% bigger) | QR |
| Decoder input | black or white per module | grey level per module, used to pick erasures | QR |
| Finding the symbol | frame found from the image | position, level and mask given | QR |
| Finder patterns | frame spared | finder, timing and alignment patterns spared | QR (its finders are the fragile ones) |
| Reported | success rate only | success rate only | even (no speed race) |

The last column is a stress test: QR level **Q**, with 55% of its bytes parity and a symbol 75%
bigger (v7, 45 × 45), also read by the erasure decoder.

| Damage | CubeTag | QR-M, jsQR | QR-M, erasure decoder | QR-Q, erasure decoder |
| --- | ---: | ---: | ---: | ---: |
| Spots, 4% | 100% | 81% | 98% | 100% |
| Spots, 5% | 99% | 47% | 86% | 98% |
| Spots, 6% | 94% | 13% | 60% | 95% |
| Spots, 8% | 54% | 1% | 14% | 62% |
| Scratches, 8 | 94% | 89% | 98% | 100% |
| Scratches, 10 | 70% | 63% | 90% | 100% |
| Scratches, 12 | 33% | 33% | 62% | 100% |
| Scratches, 15 | 4% | 8% | 25% | 96% |
| One smudge, 4% | 87% | 100% | 100% | 100% |
| One smudge, 6% | 2% | 100% | 100% | 100% |
| One smudge, 10% | 0% | 94% | 96% | 100% |
| One smudge, 15% | 0% | 9% | 10% | 100% |

- **Spots (dirt, print speckle): CubeTag still wins against the similar-sized QR code.** At 6% spots
  it reads 94% of the time, against 60% for QR-M with erasures and 13% for jsQR. Only the much
  bigger QR-Q with erasures catches up (95% at 6%, 62% against 54% at 8%).
- **Erasures help QR a lot.** On spots and scratches, QR-M goes from jsQR's 13% to 60% at 6% spots,
  and from 63% to 90% at 10 scratches.
- **Scratches: QR-M with erasures now wins** (90% against 70% at 10 scratches).
- **One big smudge: QR wins clearly.** Reed–Solomon counts damage in bytes, so a smudge over 60
  neighbouring modules costs it only a few bytes. The same smudge costs CubeTag about 60 bit errors,
  past what its votes fix (reliably about 25–30).

CubeTag has not yet used grey levels the way the erasure decoder does. That is the next step (see
below).

### All settings

"jsQR" damages everything, finders included. "Spared" leaves the finder patterns (QR) and frame
(CubeTag) undamaged. QR-L and QR-M are v5, 37 × 37; QR-Q is v7, 45 × 45.

**Spots (% of area)**

| Spots | CubeTag | QR-L jsQR | QR-L jsQR, spared | QR-L erasures, spared | QR-M jsQR | QR-M jsQR, spared | QR-M erasures, spared | QR-Q jsQR | QR-Q jsQR, spared | QR-Q erasures, spared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| 1% | 100% | 93% | 100% | 100% | 93% | 100% | 100% | 89% | 100% | 100% |
| 2% | 100% | 78% | 94% | 100% | 87% | 100% | 100% | 82% | 100% | 100% |
| 3% | 100% | 32% | 49% | 85% | 75% | 98% | 100% | 72% | 100% | 100% |
| 4% | 100% | 3% | 5% | 35% | 53% | 81% | 98% | 67% | 99% | 100% |
| 5% | 99% | 0% | 1% | 10% | 23% | 47% | 86% | 54% | 92% | 98% |
| 6% | 94% | 0% | 0% | 2% | 9% | 13% | 60% | 32% | 66% | 95% |
| 8% | 54% | 0% | 0% | 0% | 0% | 1% | 14% | 4% | 9% | 62% |

**Scratches**

| Scratches | CubeTag | QR-L jsQR | QR-L jsQR, spared | QR-L erasures, spared | QR-M jsQR | QR-M jsQR, spared | QR-M erasures, spared | QR-Q jsQR | QR-Q jsQR, spared | QR-Q erasures, spared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| 2 | 100% | 93% | 100% | 100% | 93% | 100% | 100% | 93% | 100% | 100% |
| 4 | 100% | 77% | 92% | 98% | 86% | 100% | 100% | 85% | 100% | 100% |
| 6 | 99% | 46% | 64% | 75% | 75% | 98% | 100% | 82% | 99% | 100% |
| 8 | 94% | 13% | 24% | 35% | 61% | 89% | 98% | 74% | 99% | 100% |
| 10 | 70% | 3% | 7% | 10% | 38% | 63% | 90% | 67% | 97% | 100% |
| 12 | 33% | 1% | 1% | 1% | 15% | 33% | 62% | 57% | 91% | 100% |
| 15 | 4% | 0% | 0% | 1% | 1% | 8% | 25% | 40% | 77% | 96% |

**One smudge (% of area)**

| One smudge | CubeTag | QR-L jsQR | QR-L jsQR, spared | QR-L erasures, spared | QR-M jsQR | QR-M jsQR, spared | QR-M erasures, spared | QR-Q jsQR | QR-Q jsQR, spared | QR-Q erasures, spared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| 2% | 100% | 83% | 100% | 100% | 84% | 100% | 100% | 88% | 100% | 100% |
| 4% | 87% | 84% | 100% | 100% | 82% | 100% | 100% | 88% | 100% | 100% |
| 6% | 2% | 39% | 55% | 71% | 82% | 100% | 100% | 88% | 100% | 100% |
| 8% | 0% | 1% | 11% | 17% | 81% | 100% | 100% | 88% | 100% | 100% |
| 10% | 0% | 0% | 3% | 5% | 75% | 94% | 96% | 88% | 100% | 100% |
| 12% | 0% | 0% | 0% | 1% | 30% | 46% | 58% | 88% | 100% | 100% |
| 15% | 0% | 0% | 0% | 0% | 1% | 9% | 10% | 86% | 98% | 100% |

With nothing spared, the QR finder squares become a weak point for jsQR: QR-M already fails 7% of the
time at 1% spots. That is a property of the finders, not of the codes, so it is kept out of the
headline.

**Speed.** Both readers spend a few milliseconds on the image, and jsQR also searches for the symbol
at any position and angle, so total read times are not a fair race. The EgCyclic decoding step alone
takes tens to a few hundred microseconds in WebAssembly, more when there is more to fix.

No decoder returned wrong text in any run: every failure was a failure to read.

## Layout

```
wasm/        Rust: payload framing + CRC over ecc-hypercube's EgCyclic, and the reed-solomon
             crate for the QR erasure decoder, as plain C ABI exports
web/         the page: cubetag.js (symbol, reader, codec loader), qr.js (QR + jsQR),
             qrrs.js (QR erasure reader), damage.js, lab.js (one trial), app.js
web/vendor/  jsQR 1.4.0 (Apache-2.0) and qrcode-generator 1.4.4 (MIT), for the comparison
bench/       sweep.mjs (the same trials in Node, as CSV), tables.mjs (README tables)
test/        qrrs.test.mjs: the Reed–Solomon crate and the QR reader
```

## How the libraries are brought in

The page has no bundler and no build step. Everything it loads is committed under `web/`, so a
clone can be served as is. The four outside pieces are pinned and come in as follows.

**ecc-hypercube (the EgCyclic decoder) and the `reed-solomon` crate, compiled to WebAssembly.**

- `wasm/Cargo.toml` takes ecc-hypercube as a Rust git dependency, pinned to commit `b12b271`, and
  `reed-solomon` (MIT, a port of the Wikiversity "Reed–Solomon codes for coders" decoder) pinned to
  `=0.2.1`. `wasm/Cargo.lock` is committed.
- `wasm/src/lib.rs` adds the CubeTag payload framing (length byte, CRC-16) and exports a plain C ABI:
  `ct_in_ptr`, `ct_out_ptr`, `ct_capacity`, `ct_encode`, `ct_decode` and `ct_flips` for CubeTag,
  and `rs_decode` (errors and erasures, with a parity reserve) and `rs_encode` for the QR side.
- There is no wasm-bindgen and no JS glue file, and the module imports nothing.
- `npm run build:wasm` runs `cargo build --release --target wasm32-unknown-unknown` (LTO,
  `panic = "abort"`, stripped) and copies the result to `web/cubetag.wasm`.
- `loadCodec` in `web/cubetag.js` loads it with `fetch` and `WebAssembly.instantiate`. It writes
  bytes into the input buffer, calls an export and reads the output buffer.

**jsQR and qrcode-generator (the QR side of the comparison).**

- `package.json` lists both as exact-version npm dev dependencies: `jsqr` 1.4.0 and
  `qrcode-generator` 1.4.4. `package-lock.json` is committed.
- `npm run vendor` copies their browser builds, unchanged apart from a one-line header naming the
  version, license and source, to `web/vendor/jsQR.js` and `web/vendor/qrcode.js`.
- The page loads them with plain `<script>` tags, which define the globals `jsQR` and `qrcode`.
  `app.js` passes those into `lab.js`, so the page needs no CDN.
- The Node benchmark imports the same two packages from `node_modules`.
- Neither library is used to read a CubeTag. They only make and read the QR codes compared against.

**The lab's own code.**

- `web/*.js` are plain ES modules that never touch the DOM, except `app.js`.
- The page and `bench/sweep.mjs` import the same files, so the page and the published numbers come
  from the same code.

From a fresh clone:

```sh
npm install                                 # jsQR + qrcode-generator, for vendor and the benchmark
npm run vendor                              # refresh web/vendor (already committed)
rustup target add wasm32-unknown-unknown
npm run build:wasm                          # refresh web/cubetag.wasm (already committed)
npm run serve                               # http://localhost:8137
npm run sweep -- speckle 200 M spare        # one sweep, as CSV
node bench/tables.mjs                       # the README tables from bench/results
node test/qrrs.test.mjs                     # Reed–Solomon and QR reader checks
```

Building the WebAssembly module again gives a byte-identical `web/cubetag.wasm` with the same Rust
toolchain (1.99.0).

## Not done yet

- Reading from a phone camera (finding a tilted symbol and correcting perspective).
- Soft decoding for CubeTag: its reader already measures each module's grey level, which a soft
  decoder could use instead of rounding to black or white, as the QR erasure decoder does.
- Erasures or interleaved codewords for large smudges.

## Credits

Built with the help of [Claude](https://claude.com/claude-code), Anthropic's AI assistant.

## License

MIT or Apache-2.0, at your option.
