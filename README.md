# CubeTag

A QR-like 2D code protected by a code from the hypercube, the cyclic Euclidean-geometry code
EG(2, 2⁵) from [ecc-hypercube](https://github.com/btue113/ECC-HyperCube), decoded in the browser.

The repo is a **damage lab**: the same text is drawn as a standard QR code and as a CubeTag. Both get
exactly the same spots, scratches or smudge, and each is read back from the damaged pixels, the QR code
by [jsQR](https://github.com/cozmo/jsQR) and the CubeTag by a 61 KB (24 KB gzipped) WebAssembly
decoder. No server, no build step, no framework.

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

## Results

Success rate over 200 damage patterns per level, 79-byte text, both symbols drawn at 6 pixels per
module. Reproduce with `npm run sweep -- <kind> 200 <level> [spare]`; the CSVs are in
[`bench/results`](bench/results).

### Headline: settings that favour the QR code

The headline comparison is set up so that every difference we could not remove goes QR's way. The
main opponent is QR level **M**, the closest QR code in size:

| | CubeTag | QR-M | Favours |
| --- | --- | --- | --- |
| Payload | 79 bytes | 79 bytes | even |
| Module size, damage size | same, in module units | same | even |
| Error correction | 24% of the bits are parity | 36% of the bytes are parity | QR |
| Symbol area | 34 × 34 = 1156 modules | v5 37 × 37 = 1369 modules (18% bigger) | QR |
| Finder patterns | frame spared | finder, timing and alignment patterns spared | QR (its finders are the fragile ones) |
| Reported | success rate only | success rate only | even (no speed race: jsQR also searches for tilted symbols) |

These are the lab's default settings. The last column is a stress test, QR level **Q**: 55% of its
bytes are parity and the symbol is 75% bigger (v7, 45 × 45).

| Damage | CubeTag | QR-M, finders spared | QR-Q, finders spared |
| --- | ---: | ---: | ---: |
| Spots, 4% of the area | **100%** | 81% | 98% |
| Spots, 5% | **98%** | 47% | 92% |
| Spots, 6% | **94%** | 12% | 66% |
| Spots, 8% | **54%** | 1% | 9% |
| 8 scratches | **94%** | 89% | 98% |
| 10 scratches | **70%** | 63% | 96% |
| 12 scratches | 33% | 33% | 91% |
| One smudge, 4% of the area | 87% | **100%** | 100% |
| One smudge, 6% | 2% | **100%** | 100% |
| One smudge, 10% | 0% | **94%** | 100% |

- **Spots (dirt, print speckle): CubeTag wins clearly.** At 6% spots it reads 94% of the time,
  against 12% for the similar-sized QR-M, with a smaller symbol and a third less parity. Only the much
  bigger QR-Q gets close, and it still falls behind from 5% spots.
- **Scratches: about even with QR-M**, behind the bigger QR-Q.
- **One big smudge: the QR code wins.** Reed–Solomon counts damage in bytes, so a smudge over 60
  neighbouring modules costs it only a few bytes. The same smudge costs CubeTag about 60 bit errors,
  past what its votes fix (reliably about 25–30). A CubeTag would need erasure marking or several
  interleaved codewords to compete here.

### All settings

"Spared" leaves the finder patterns (QR) and frame (CubeTag) undamaged; the other columns damage
everything. QR-L and QR-M are v5, 37 × 37; QR-Q is v7, 45 × 45.

**Spots** (ink or paper dots 0.6 module wide, % of the symbol area):

| spots | CubeTag | QR-L | QR-M | QR-M spared | QR-Q (75% bigger) | QR-Q spared |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2% | **100%** | 78% | 86% | 100% | 81% | 100% |
| 4% | **100%** | 3% | 53% | 81% | 67% | 98% |
| 5% | **98%** | 0% | 23% | 47% | 54% | 92% |
| 6% | **94%** | 0% | 9% | 12% | 32% | 66% |
| 8% | **54%** | 0% | 0% | 1% | 4% | 9% |

**Scratches** (lines 0.4 module wide):

| scratches | CubeTag | QR-L | QR-M | QR-M spared | QR-Q | QR-Q spared |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 6 | **99%** | 46% | 75% | 98% | 82% | 99% |
| 8 | **94%** | 13% | 60% | 89% | 74% | 98% |
| 10 | 70% | 3% | 38% | 63% | 67% | **96%** |
| 12 | 33% | 1% | 15% | 33% | 57% | **91%** |

**One smudge** (a single ink disk, % of the symbol area):

| smudge | CubeTag | QR-L | QR-M | QR-M spared | QR-Q | QR-Q spared |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4% | 87% | 83% | 81% | **100%** | 88% | **100%** |
| 6% | 2% | 39% | 81% | **100%** | 88% | **100%** |
| 10% | 0% | 0% | 74% | 94% | 88% | **100%** |

With nothing spared, the QR finder squares become a weak point: QR-M already fails 7% of the time
at 1% spots. CubeTag's frame is found from medians over every row and column, so a few spots on it
do nothing. That is a real-world advantage, but it is a property of the finders, not of the codes,
so it is kept out of the headline.

**Speed.** Both readers spend a few milliseconds on the image, and jsQR also searches for the symbol
at any position and angle, so total read times are not a fair race. The EgCyclic decoding step alone
takes tens to a few hundred microseconds in WebAssembly, more when there is more to fix.

Neither reader ever returned wrong text in these runs: every failure was a failure to read.

## Layout

```
wasm/        Rust: payload framing + CRC, C ABI exports over ecc-hypercube's EgCyclic
web/         the page: cubetag.js (symbol, reader), qr.js, damage.js, lab.js (one trial), app.js
web/vendor/  jsQR 1.4.0 (Apache-2.0) and qrcode-generator 1.4.4 (MIT), for the comparison
bench/       sweep.mjs: the same trials in Node, as CSV
```

## How the libraries are brought in

The page has no bundler and no build step. Everything it loads is committed under `web/`, so a
clone can be served as is. The three outside pieces are pinned and come in as follows.

**ecc-hypercube (the EgCyclic decoder), compiled to WebAssembly.**

- `wasm/Cargo.toml` takes it as a Rust git dependency, pinned to commit `b12b271`, and
  `wasm/Cargo.lock` is committed.
- `wasm/src/lib.rs` adds the payload framing (length byte, CRC-16) and exports a plain C ABI:
  `ct_in_ptr`, `ct_out_ptr`, `ct_capacity`, `ct_encode`, `ct_decode` and `ct_flips`.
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
npm run sweep -- speckle 200 M              # one results table, as CSV
```

Building the WebAssembly module again gives a byte-identical `web/cubetag.wasm` with the same Rust
toolchain (1.99.0).

## Not done yet

- Reading from a phone camera (finding a tilted symbol and correcting perspective).
- Soft decoding: the reader already measures each module's grey level, which a soft decoder could
  use instead of rounding to black or white.
- Erasures for large smudges.

The QR side is read by jsQR, which corrects errors only, like the common open-source QR readers. A QR
reader that also marks unreliable bytes as erasures does better (at 6% spots, QR-M rose from 13% to
60%, still behind CubeTag's 94%), but few readers do that. That experiment is in commit `e3d13c0`.

## Credits

Built with the help of [Claude](https://claude.com/claude-code), Anthropic's AI assistant.

## License

MIT or Apache-2.0, at your option.
