## What changes for a visitor



## How to check it

A link to the place, such as `/walk/#downtown-mall`, and what to look for. For a change you can see, add a picture from before and one from after.

## Sources

For new data or a new picture: where it comes from and its licence. Write "none" if there is nothing new.

## Checks

- [ ] `node charlottesville/walk/bundle.mjs` and `node tools/data.mjs`
- [ ] `node tools/check.mjs` with the places this touches, at desktop size and with `--size 390x844`
- [ ] Anything that no record gives is marked as drawn
- [ ] No owner names, contact details or other private facts
