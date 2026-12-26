# smartcube-web-bluetooth (copied source)

Source: https://github.com/poliva/smartcube-web-bluetooth, version 4.1.0,
commit 2077416d6c828ec926dee424cf1bbfe4c0f25a47. MIT licence, see `LICENSE.txt`.

It is kept here because the package is not on npm: installing it from GitHub
means cloning and compiling it on every install and every Cloudflare build.

## Local changes

- `src/gan-smart-timer.ts`: a corrupted packet is ignored instead of ending the
  event stream, and a timer that was already picked can be passed in.
- `src/trace.ts` is new: the app can list what a cube sent and was sent. The
  GAN, MoYu and QiYi drivers and `src/gatt-characteristic-write.ts` report to it.
- `src/smartcube/connect.ts`: a cube can be opened again without the browser's
  picker, an attempt can be stopped, and a connection that ends early is
  reported at once and no longer makes the cube's address be forgotten. A cube is
  asked for its model, position and battery once, in csTimer's order, and its
  answers are kept until the app listens.
- `src/gan-cube-protocol.ts`: the connection is no longer closed when the cube
  says it is ending it (as in csTimer), nor when missed turns cannot be fetched:
  the cube is asked for its position instead.
- `src/gan-turn-line.ts` is new and replaces the move buffers of generations 3
  and 4: lost turns are asked for until they arrive, also across number 255 and
  when the question or the answer was lost, and positions wait for their turns.
  Some cubes number every position 0, so those are placed by comparing states
  (`src/smartcube/turns-between.ts`).
- `src/gan-gen234-packet-validate.ts`: a second-generation GAN cube that was just
  switched on may leave the places of older turns empty.
- `src/gan-gen1.ts`: one read at a time, positions carry the number of the turn
  they belong to, half turns are reported, and motion data is not switched on.
- `src/smartcube/protocols/qiyi.ts`: one hello per connection, an answer to
  every turn as in csTimer, and the position in each message corrects missed turns.
- `src/smartcube/protocols/moyu32.ts`: motion data is not switched on, and empty
  places in the turn history no longer hide the first turns after a restart.
