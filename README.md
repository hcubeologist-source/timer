# Cube Timer

A free, open source timer for speedcubing. The name is a placeholder.

- Scrambles and pictures for all 18 WCA events of 2027, FTO included.
- Smart cubes: do the scramble, inspection starts, the first turn starts the clock and solving the cube stops it. A cube on screen copies every turn.
- GAN and QiYi timers, which also start inspection from their reset button, plus keyboard, touch, typed results and the four-key start from the 2027 WCA rules.
- An always-on-top pop-out for timing over other apps.
- Sessions, averages, graphs and practice days.
- Import of csTimer exports and CSV files, and backups of its own.

Solves are stored only in your browser. Trainers and algorithm sheets are still to come.

## Run it

```
npm install
npm run dev
```

`npm test` runs the tests, `npm run typecheck` checks types, and `npm run build` writes the site to `dist`.

## Licence and credits

GNU GPL version 3, see [LICENSE](LICENSE).

- [csTimer](https://github.com/cs0x7f/cstimer) (GPLv3): the QiYi timer driver in `src/devices/qiyiTimer.ts` is adapted from it.
- [cubing.js](https://github.com/cubing/cubing.js) (MPL 2.0 or GPLv3): scrambles and scramble pictures.
- [@cubing/icons](https://github.com/cubing/icons) (MIT): event icons.
- [DM Sans](https://github.com/googlefonts/dm-fonts) (OFL 1.1): the typeface.
- [smartcube-web-bluetooth](https://github.com/poliva/smartcube-web-bluetooth) (MIT): smart cubes and the GAN timer. A copy is in `vendor/`.
