# csTimer solvers (copied source)

Source: https://github.com/cs0x7f/cstimer, commit f804ec2e76c7b3eb2901e093a4553fd60683686c,
by Chen Shuang. GPLv3, see `LICENSE`.

- `min2phase.js` is `src/js/lib/min2phase.js`: solves a 3x3.
- `square1.js` is the solver of `src/js/scramble/scramble_sq1_new.js`: solves a Square-1.
- `mathlib.js` holds the few helpers of `src/js/lib/mathlib.js` that they use.

## Local changes

- Each file is a module with an export instead of a global variable.
- Random numbers come from the browser's secure source.
- `square1.js` leaves out the cube shape and PLL trainers and their pictures.
