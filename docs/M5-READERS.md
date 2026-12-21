# M5 reader adoption

All three apps replaced their local PortableDoc readers with `@portable-doc/react`.
Each merged pull request lists the corresponding file as removed.

| App | Removed reader | Merged PR | Merge commit |
|---|---|---|---|
| Barkever | `app/src/ui/Blocks.tsx` | [#80][notes] | [`f4ec6f79`][notes-merge] |
| Barkpark Studio | `app/src/components/PortableDocView.tsx` | [#1731][studio] | [`237f330b`][studio-merge] |
| Barkpark Next starter | `components/portable-doc.tsx` | [#2][starter] | [`bac7d3dc`][starter-merge] |

[notes]: https://github.com/FRIKKern/barkever/pull/80
[notes-merge]: https://github.com/FRIKKern/barkever/commit/f4ec6f79fe6df73117fd4e4bd4ac9fd681989280
[studio]: https://github.com/FRIKKern/barkpark-studio/pull/1731
[studio-merge]: https://github.com/FRIKKern/barkpark-studio/commit/237f330b48c13a866247d56a0e229672724b8371
[starter]: https://github.com/FRIKKern/barkpark-next-starter/pull/2
[starter-merge]: https://github.com/FRIKKern/barkpark-next-starter/commit/bac7d3dc59b12f2134fe9455153de3e4375abbc3
