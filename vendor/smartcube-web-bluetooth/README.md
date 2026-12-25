# smartcube-web-bluetooth (copied source)

Source: https://github.com/poliva/smartcube-web-bluetooth, version 4.1.0,
commit 2077416d6c828ec926dee424cf1bbfe4c0f25a47. MIT licence, see `LICENSE.txt`.

It is kept here because the package is not on npm: installing it from GitHub
means cloning and compiling it on every install and every Cloudflare build.

## Local changes

- `src/gan-smart-timer.ts`: a corrupted packet is ignored instead of ending the
  event stream.
