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
module. "Spared" leaves the finder patterns (QR) and frame (CubeTag) undamaged, so only the
error-correcting codes are compared. Reproduce with `npm run sweep -- <kind> 200 <level> [spare]`; the
CSVs are in [`bench/results`](bench/results).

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

What this shows:

- **Scattered damage (dirt, print defects, scuffs): CubeTag wins.** At 4% spots it still reads every
  time, while QR-L reads 3% of the time and QR-M about half the time, from a smaller symbol with less
  parity (24% of the bits, against 36% for QR-M). Even QR-Q, 75% bigger and with spared finders,
  falls behind from 5% spots.
- **The QR finder squares are a weak point.** With them damaged too, QR-M already fails 7% of the
  time at 1% spots. CubeTag's frame is found from medians over every row and column, so a few spots
  on it do nothing.
- **One big smudge: QR wins.** Reed–Solomon counts damage in bytes: a smudge over 60 neighbouring
  modules costs QR only a few bytes, but costs CubeTag 60 bit errors, past what its votes can fix
  (it reliably fixes about 25–30). A CubeTag would need erasure marking or several interleaved
  codewords to compete here.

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

Rebuild the WebAssembly module with `npm run build:wasm` (needs the `wasm32-unknown-unknown` Rust
target).

## Not done yet

- Reading from a phone camera (finding a tilted symbol and correcting perspective).
- Soft decoding: the reader already measures each module's grey level, which a soft decoder could
  use instead of rounding to black or white.
- Erasures for large smudges.

## License

MIT or Apache-2.0, at your option.
