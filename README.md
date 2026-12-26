# Cube Timer

A free, open source timer for speedcubing. The name is a placeholder.

- Scrambles and pictures for all 18 WCA events of 2027, FTO included. Each is made on your device in the format of the WCA's own scramble program, with the next few kept ready.
- Smart cubes: do the scramble, inspection starts, the first turn starts the clock and solving the cube stops it. A cube on screen copies every turn.
- GAN timers, which also start inspection from their reset button, and other Bluetooth timers and adapters such as QiYi's, plus keyboard, touch, typed results and the four-key start from the 2027 WCA rules.
- A timer and a smart cube together: the timer starts and stops the clock and the cube records the turns, which also gives the pickup and drop times, and a +2 or DNF by itself when the cube is not solved. One way of timing is chosen at a time, in Settings or at the top of the page.
- An always-on-top pop-out for timing over other apps.
- Sessions, averages, graphs and practice days.
- Import of csTimer exports and CSV files, and backups of its own.

Solves are stored only in your browser. Trainers and algorithm sheets are still to come.

## Coach

`src/coach` finds whole solutions for a scramble that a person can turn and learn from, for 3x3 (CFOP), 3x3 one-handed, 2x2, 4x4 (Yau or Reduction), Pyraminx and Skewb. `fingers.ts` judges how easy moves are for the hands, which `hands.ts` sets, and `judge.ts` how much looking a step takes. The algorithms are in `algs.json`, copied from the author's own algorithm pages with `node scripts/import-algs.mjs <export>`. `node scripts/import-pictures.mjs ../home-page` then brings the pictures of the cases, which are the ones on the home page. `algsOneHanded.json` has the other ways to do each case, of which one hand gets the easiest.

For a 4x4, `reduce.ts` makes a 3x3 of it, pairing the edges as good solvers do: with Yau in 3-2-3 rounds unless that is switched off, the first three lined up in the middle layers after a `Uw` or `Uw'` of one's choice, going round with `y` or `y'` until the open slot is in front, with Reduction two at a time from the first to the last three. It turns the whole cube so that they go in at the front. `fourByFour.ts` hands that to the 3x3 solver, with the two parities a 3x3 never has, alone or together with OLL or PLL. The last four centres go round the cube, each beside the one before, in the order BOGR or BRGO if somebody prefers one. A Pyraminx goes on from the V with the edge at the back and the last three (intuitive L4E), with the last four at once, or with the whole side.

`typed.ts` reads moves somebody typed, a scramble or a solve, and names the first one that is no move of that puzzle. `review.ts` goes over a 3x3 solve step by step, and `reviewStages.ts` does the same for 2x2, 4x4, Pyraminx and Skewb: each part is held against what the coach would have done from the same position. `reviewWords.ts` puts it into words. `splitsText.ts` writes any solution, the coach's or somebody's own, as the scramble and a line for each step, the way reconstructions are written.

`course.ts` goes through a solution on any puzzle, and `lesson.ts` adds the smart cube for 3x3, with one hand or two. `tutor.ts` runs a lesson: it keeps up with a smart cube through `guide.ts`, and asks for a new way when the cube has left the old one. The screen is `src/ui/Coach.tsx`, with the lesson in `LessonView.tsx` and what somebody knows in `Know.tsx`. While it is open nothing is timed.

`review.ts` goes over somebody's own 3x3 solve, recorded by a smart cube or typed in (`typed.ts` reads the moves). It splits the solve into steps, compares each one with the best way on from that very place, and grades it from brilliant to blunder. It also finds turns that did nothing, algorithms for the wrong case with the case they left, and pairs that went in wrong first. `reviewWords.ts` says it in words, and the screens are `OwnSolve.tsx` and `ReviewView.tsx`.

## Run it

```
npm install
npm run dev
```

`npm test` runs the tests, `npm run typecheck` checks types, and `npm run build` writes the site to `dist`.

## Licence and credits

GNU GPL version 3, see [LICENSE](LICENSE).

- [csTimer](https://github.com/cs0x7f/cstimer) (GPLv3): the 3x3 and Square-1 scramblers, copied into `vendor/cstimer`, and the QiYi timer driver that `src/devices/qiyiTimer.ts` is adapted from.
- [TNoodle](https://github.com/thewca/tnoodle-lib) (GPLv3): the rules for official scrambles.
- [cubing.js](https://github.com/cubing/cubing.js) (MPL 2.0 or GPLv3): 4x4 and FTO scrambles, and pictures of the puzzles that are not cubes.
- [@cubing/icons](https://github.com/cubing/icons) (MIT): event icons.
- [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL 1.1): the typeface.
- [smartcube-web-bluetooth](https://github.com/poliva/smartcube-web-bluetooth) (MIT): smart cubes and the GAN timer. A copy is in `vendor/`.
