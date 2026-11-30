# CubeTag

A QR-like 2D code protected by a code from the hypercube, the cyclic Euclidean-geometry code
EG(2, 2⁵) from [ecc-hypercube](https://github.com/btue113/ECC-HyperCube), decoded in the browser.

The repo is a **damage lab**: the same text is drawn as a standard QR code and as a CubeTag. Both get
exactly the same spots, scratches or smudge, and each is read back from the damaged pixels, the QR code
by [jsQR](https://github.com/cozmo/jsQR) and the CubeTag by a 64 KB (25 KB gzipped) WebAssembly
decoder. No server, no build step, no framework.

There is also a **camera scanner** (`scan.html`): point a phone at a CubeTag and a QR code, for
example the printable **test sheet** (`sheet.html`) after marking it with a pen, and every frame is
read by both decoders.

```sh
npm run serve        # then open http://localhost:8137 (the camera works on localhost or HTTPS)
```

## The scanner

`web/scanner.js` finds a CubeTag in a camera frame with [OpenCV.js](https://docs.opencv.org/4.12.0/)
and hands it to the same reader the lab uses:

1. Grey, blur and an adaptive threshold, which copes with uneven light.
2. Contours, kept when they are convex quadrilaterals, largest first. The CubeTag's solid frame is one.
3. Each candidate is warped to an upright square with a white margin, and its 32 × 32 cells are read
   once. The frame is the same on all four sides, so the cells are decoded in all four orientations
   (microseconds each), and the CRC-16 inside the payload picks the right one.

jsQR reads the same frames for the QR code, and the page shows each code's success rate over the
last 60 frames. On synthetic photos (tilted up to 18%, any rotation, light falling from 100% to 55%
across the frame, blur and noise) the scanner reads 40 of 40, with or without a 6% smudge, in a median
12–18 ms per 960 × 720 frame (50 ms at worst) on a laptop (`npm test`).

## The symbol

| | CubeTag | QR code |
| --- | --- | --- |
| Error-correcting code | EgCyclic (1023, 781), majority-vote decoding | Reed–Solomon over bytes |
| Size for the 79-byte test text | 34 × 34 = 1156 modules, always | v5-L/M 37 × 37 = 1369; v7-Q 45 × 45 = 2025 |
| Payload | up to 94 bytes, with a CRC-16 that rejects a wrong decode | depends on version and level |
| Finding the symbol | a solid one-module frame | three finder squares, timing, alignment |

The 1023 codeword bits fill a 32 × 32 data area in a fixed shuffled order, so a scratch or a group of
spots lands on bits scattered over the whole codeword.

**Smudges are read as erasures.** A shuffled codeword almost never puts 16 modules of one colour in
a solid 4 × 4 square (a chance of 2 in 65,536 per square), but a smudge or a patch of glare is made
of them. The reader marks the cells under such squares as *unknown* and, if a plain decode fails,
decodes again with them as erasures. Each unknown bit is filled by a majority vote of the code's
parity checks (affine lines) that have it as their only unknown, round by round, and the filled word
goes to EgCyclic's ordinary decoder. An unknown bit costs far less than a wrong one: the 1023-bit code
fixes 16 wrong bits for certain, but recovers about 120 random unknown bits. This step is part of
CubeTag (`fill_erasures` in `wasm/src/lib.rs`), not ecc-hypercube.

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
| Spots, 4% | 100% | 81% | 99% |
| Spots, 5% | 99% | 47% | 92% |
| Spots, 6% | 94% | 13% | 66% |
| Spots, 8% | 54% | 1% | 9% |
| Scratches, 6 | 99% | 98% | 99% |
| Scratches, 8 | 94% | 89% | 99% |
| Scratches, 10 | 70% | 63% | 97% |
| Scratches, 12 | 33% | 33% | 91% |
| One smudge, 8% | 100% | 100% | 100% |
| One smudge, 10% | 100% | 94% | 100% |
| One smudge, 12% | 93% | 46% | 100% |
| One smudge, 15% | 23% | 9% | 98% |

- **Spots (dirt, print speckle): CubeTag wins clearly.** At 6% spots it reads 94% of the time,
  against 13% for the similar-sized QR-M, with a smaller symbol and a third less parity. Even the much
  bigger QR-Q falls behind from 5% spots.
- **One smudge: CubeTag wins against QR-M.** Marked as unknown, a smudge over 12% of the symbol still
  reads 93% of the time, against 46% for QR-M. Only the much bigger QR-Q does better.
- **Scratches: about even with QR-M**, behind the bigger QR-Q. Scratches are thin, so they are not
  marked as smudges and count as wrong bits.

### All settings

"Spared" leaves the finder patterns (QR) and frame (CubeTag) undamaged; the other columns damage
everything. QR-L and QR-M are v5, 37 × 37; QR-Q is v7, 45 × 45. Spots are ink or paper dots 0.6 module
wide, scratches are lines 0.4 module wide, and the smudge is one ink disk. Print these tables with
`node bench/tables.mjs`.

**Spots** (% of the area)

| Spots | CubeTag | QR-L | QR-L spared | QR-M | QR-M spared | QR-Q | QR-Q spared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| 1% | 100% | 93% | 100% | 93% | 100% | 89% | 100% |
| 2% | 100% | 78% | 94% | 87% | 100% | 82% | 100% |
| 3% | 100% | 32% | 49% | 75% | 98% | 72% | 100% |
| 4% | 100% | 3% | 5% | 53% | 81% | 67% | 99% |
| 5% | 99% | 0% | 1% | 23% | 47% | 54% | 92% |
| 6% | 94% | 0% | 0% | 9% | 13% | 32% | 66% |
| 8% | 54% | 0% | 0% | 0% | 1% | 4% | 9% |

**Scratches**

| Scratches | CubeTag | QR-L | QR-L spared | QR-M | QR-M spared | QR-Q | QR-Q spared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| 2 | 100% | 93% | 100% | 93% | 100% | 93% | 100% |
| 4 | 100% | 77% | 92% | 86% | 100% | 85% | 100% |
| 6 | 99% | 46% | 64% | 75% | 98% | 82% | 99% |
| 8 | 94% | 13% | 24% | 61% | 89% | 74% | 99% |
| 10 | 70% | 3% | 7% | 38% | 63% | 67% | 97% |
| 12 | 33% | 1% | 1% | 15% | 33% | 57% | 91% |
| 15 | 4% | 0% | 0% | 1% | 8% | 40% | 77% |

**One smudge** (% of the area)

| One smudge | CubeTag | QR-L | QR-L spared | QR-M | QR-M spared | QR-Q | QR-Q spared |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0% | 100% | 100% | 100% | 100% | 100% | 100% | 100% |
| 2% | 100% | 83% | 100% | 84% | 100% | 88% | 100% |
| 4% | 100% | 84% | 100% | 82% | 100% | 88% | 100% |
| 6% | 100% | 39% | 55% | 82% | 100% | 88% | 100% |
| 8% | 100% | 1% | 11% | 81% | 100% | 88% | 100% |
| 10% | 100% | 0% | 3% | 75% | 94% | 88% | 100% |
| 12% | 93% | 0% | 0% | 30% | 46% | 88% | 100% |
| 15% | 23% | 0% | 0% | 1% | 9% | 86% | 98% |

With nothing spared, the QR finder squares become a weak point: QR-M already fails 7% of the time
at 1% spots. CubeTag's frame is found from medians over every row and column, so a few spots on it
do nothing. That is a real-world advantage, but it is a property of the finders, not of the codes,
so it is kept out of the headline.

**Speed.** Both readers spend a few milliseconds on the image, and jsQR also searches for the symbol
at any position and angle, so total read times are not a fair race. The EgCyclic decoding step alone
takes tens to a few hundred microseconds in WebAssembly, more when there is more to fix.

Neither reader ever returned wrong text in these runs, and CubeTag's CRC-16 never had to reject a
decode: every failure was a failure to read.

## Layout

```
wasm/        Rust: payload framing + CRC, C ABI exports over ecc-hypercube's EgCyclic
web/         index.html + app.js (damage lab), scan.html + scan.js (camera), sheet.html (print);
             cubetag.js (symbol, reader, smudge marking), scanner.js (OpenCV.js detection),
             qr.js, damage.js, lab.js (one trial), style.css
web/vendor/  jsQR 1.4.0 (Apache-2.0) and qrcode-generator 1.4.4 (MIT), for the comparison
bench/       sweep.mjs (the same trials in Node, as CSV), tables.mjs (the README tables)
test/        scan.test.mjs (the scanner on synthetic photos)
```

## How the libraries are brought in

The pages have no bundler and no build step. Everything the damage lab and the test sheet load is
committed under `web/`, so a clone can be served as is. The outside pieces are pinned and come in as
follows.

**ecc-hypercube (the EgCyclic decoder), compiled to WebAssembly.**

- `wasm/Cargo.toml` takes it as a Rust git dependency, pinned to commit `9063058` (0.5.1), and
  `wasm/Cargo.lock` is committed. CubeTag uses only its public `EgCyclic` API.
- `wasm/src/lib.rs` adds the payload framing (length byte, CRC-16) and the smudge erasure filling,
  and exports a plain C ABI:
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

**OpenCV.js 4.12.0 (the scanner only).**

- The scanner page loads it from jsDelivr, pinned to `@techstark/opencv-js@4.12.0-release.1`
  (Apache-2.0), an npm package of the official `docs.opencv.org/4.12.0/opencv.js` build. It is
  11 MB, about 3 MB compressed, so it is not committed and the lab and test sheet do not load it.
- The same version is an exact npm dev dependency, so `test/scan.test.mjs` runs the scanner in Node.
- The Emscripten module is "thenable": `readyOpenCV` in `scanner.js` waits for `cv.Mat` instead of
  awaiting the module, which would never settle.

**The lab's own code.**

- `web/*.js` are plain ES modules that never touch the DOM, except `app.js`.
- The page and `bench/sweep.mjs` import the same files, so the page and the published numbers come
  from the same code.

From a fresh clone:

```sh
npm install                                 # jsQR, qrcode-generator, OpenCV.js, for vendor, benchmark, tests
npm run vendor                              # refresh web/vendor (already committed)
rustup target add wasm32-unknown-unknown
npm run build:wasm                          # refresh web/cubetag.wasm (already committed)
npm run serve                               # http://localhost:8137
npm run sweep -- speckle 200 M              # one results table, as CSV
npm test                                    # the scanner on synthetic photos
```

Building the WebAssembly module again gives a byte-identical `web/cubetag.wasm` with the same Rust
toolchain (1.99.0).

## Not done yet

- Testing the scanner on real printed, damaged sheets and phone cameras (so far it is tested on
  synthetic photos and a screenshot of the test sheet).
- Soft decoding: the reader already measures each module's grey level, which a soft decoder could
  use instead of rounding to black or white.

The QR side is read by jsQR, which corrects errors only, like the common open-source QR readers. A QR
reader that also marks unreliable bytes as erasures does better (at 6% spots, QR-M rose from 13% to
60%, still behind CubeTag's 94%), but few readers do that. That experiment is in commit `e3d13c0`.

## Credits

Built with the help of [Claude](https://claude.com/claude-code), Anthropic's AI assistant.

## License

MIT or Apache-2.0, at your option.
