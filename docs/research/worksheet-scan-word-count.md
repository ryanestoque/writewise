# Worksheet scan reliability by target word count

## Paper-ready recommendation

> Based on an exploratory review of WriteWise development records, we provisionally
> recommend a maximum of six target words per worksheet. Six-word prompts passed on
> 10 of 13 first recorded scans (76.9%). The reliability of seven- and eight-word
> prompts remains unknown because the dataset contained no attempts at those lengths.
> The recommended cap should be validated under controlled scanning conditions.

## Methods

On December 4, 2026, we reviewed 499 retained scan attempts from the
`writewise-dev` environment, including successful scans, rejections, and retries.
We grouped attempts by the number of words in the assigned target text. The
first-scan rate used the earliest retained attempt for each student and activity.
The overall rate included retries. Completed scans counted as successes, including
worksheets later returned by a teacher. [Audit method](../../research/README.md#scan-success-by-target-word-count)

## Results

| Target words | First recorded scans passed | All recorded scans passed |
| ---: | ---: | ---: |
| 1 | 4/9 (44.4%) | 9/31 (29.0%) |
| 2 | 5/7 (71.4%) | 9/14 (64.3%) |
| 3 | 0/2 (0.0%) | 2/8 (25.0%) |
| 4 | 7/15 (46.7%) | 23/52 (44.2%) |
| 6 | 10/13 (76.9%) | 12/17 (70.6%) |
| 9 | 0/2 (0.0%) | 1/9 (11.1%) |
| 12 | 0/30 (0.0%) | 38/170 (22.4%) |
| 13 | 0/27 (0.0%) | 53/195 (27.2%) |
| 14 | 1/2 (50.0%) | 2/3 (66.7%) |
| **Total** | **27/107 (25.2%)** | **149/499 (29.9%)** |

Across the 12- and 13-word groups, none of the 57 first recorded scans passed.
Word-count mismatch was the most frequent rejection in both groups.

## Study limitations and follow-up

The audit used current activity prompts to estimate the original word count for
295 of the 499 attempts (59.1%). Teachers can edit prompts after a scan, so some
attempts may be grouped under the wrong count. The other 204 counts came from
recorded rejections that stated the expected word count. Group sizes varied,
and worksheet layout, handwriting, and photo quality may also have influenced
the outcomes. Deleted attempts and failures that occurred before a submission
record was saved fall outside the available history.

To validate the proposed cap, compare 6-, 7-, and 8-word prompts using the same
worksheet format, capture procedure, and WriteWise version. Use multiple prompts
at each length and have the same writers try each length in varied order. Set a
minimum acceptable first-scan success rate before collecting data and record
every attempt and its rejection reason, where applicable.
