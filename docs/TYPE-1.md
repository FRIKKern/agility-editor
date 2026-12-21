# TYPE-1 line length

The [TYPE-1 law](../feel/laws.json) limits a line to **80 graphemes, inclusive**. With the current guards, that
limit covers realistic text in the 50-case corpus and the multilingual samples. The target for typical lines is
60–75 graphemes.

## What we measured

The [portable reference](../test-support/type-wrap.mjs) uses font advances and pair kerning to check every
81-character window of the held-out invitation across 50 face and style combinations. It wraps at word boundaries
and ignores trailing spaces. The median was 65 graphemes in every case. The median excludes the final line.
The minimum and maximum include it.

For Chinese, Arabic, Hebrew, Hindi and Thai, the [Core Text samples](../test-support/type-paragraphs.mjs)
record the narrowest shaped span at each length from 30 through 81 graphemes in ten paragraph and font combinations.
Each span was measured as one 1,000-point CTLine, excluding spans that start or end with a collapsible space.
The [replay](../test/reader-paragraphs.test.mjs) checks that each column is narrower than its shortest 81-grapheme
span. Hosted browser tests check painted lines separately.

## Where the limit can fail

The browser sweep excludes two synthetic runs of zero-advance tone marks, U+A720 and U+A721.
[Hosted CI](https://github.com/FRIKKern/agility-editor/actions/runs/50585861807) counted all 82 repetitions
on one line at both 16px and 32px with the default stack and with Verdana requested. These were the only two
overflows among 6,040 Unicode samples in each sweep. The font-file input and production caps are unchanged.

Synthetic strings that exploit worst-case kerning are outside this coverage. In SF Display 28 regular, all
81 graphemes of `'·Td'.repeat(27)` fit in 51ch (62,478 font units within 63,342). The same holds for
`'·Z'.repeat(23)+'rc'.repeat(17)+'r'` in 50.5ch (61,719 within 62,721).

We also tried a conservative bound. For each glyph we applied its most negative kerning adjustment with any
measured neighbour on either side. We summed those lower bounds over each 81-grapheme window and rounded strictly
down to a half-ch step. On the same invitation, this pushed all three SF Display 28 medians below 60.

| SF Display 28 | Experimental cap | Minimum | Median | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Regular | 39ch | 20 | 57 | 58 |
| Semibold | 40.5ch | 10 | 58 | 62 |
| Bold | 41ch | 6 | 58 | 62 |

The reader keeps its current guards because the 39–41ch caps conflict with the 60–75 target.
