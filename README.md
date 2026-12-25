# Cube Timer

A free, open source timer for speedcubing. The name is a placeholder.

This is the first stage: one page that proves the difficult parts work before the full app is built on
them. It has the always-on-top pop-out, smart cubes, GAN and QiYi timers, the four-key start from the
2027 WCA rules, 3x3 and FTO scrambles, and import of csTimer's CSV files. Solves are stored only in
your browser.

## Run it

```
npm install
npm run dev
```

`npm test` runs the tests, `npm run typecheck` checks types, and `npm run build` writes the site to `dist`.

## Licence and credits

GNU GPL version 3, see [LICENSE](LICENSE).

- [csTimer](https://github.com/cs0x7f/cstimer) (GPLv3): the QiYi timer driver in `src/devices/qiyiTimer.ts` is adapted from it.
- [cubing.js](https://github.com/cubing/cubing.js) (MPL 2.0 or GPLv3): scrambles.
- [smartcube-web-bluetooth](https://github.com/poliva/smartcube-web-bluetooth) (MIT): smart cubes and the GAN timer. A copy is in `vendor/`.
