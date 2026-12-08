# Results and Discussions — Section 5 Flow

**Title:** *ISO/IEC 25010:2023 Software Quality Evaluation*  
**Aligned Objective:** Objective 5 — *To evaluate the developed system using the ISO/IEC 25010 Software Quality Model.* ([objectives-of-the-study.md](../objectives-of-the-study.md))

---

## Paragraph-by-Paragraph Flow

### Paragraph 1 — Evaluation Instrument, Scale & Respondent Profile *(Results)*
- Re-anchor to Objective 5: state that the developed WriteWise system was evaluated using a researcher-developed **ISO/IEC 25010:2023** product quality questionnaire administered to end-users after completing role-specific tasks in their respective portals.
- Specify the **six end-user-observable ISO/IEC 25010:2023 characteristics** operationalized into **18 sub-characteristic items**:
  - **A. Functional Suitability** (`3` items: `FS1` Completeness, `FS2` Correctness, `FS3` Appropriateness)
  - **B. Performance Efficiency** (`1` item: `PE1` Time Behavior)
  - **C. Interaction Capability** (`8` items: `IC1` Appropriateness recognizability, `IC2` Learnability, `IC3` Operability, `IC4` User error protection, `IC5` User engagement, `IC6` Inclusivity, `IC7` User assistance, `IC8` Self-descriptiveness)
  - **D. Reliability** (`3` items: `RE1` Faultlessness, `RE2` Availability, `RE3` Recoverability)
  - **E. Security** (`2` items: `SE1` Confidentiality, `SE2` Authenticity)
  - **F. Flexibility** (`1` item: `FL1` Adaptability)
  - *(Brief scope note:)* Note that the instrument reflects the updated **ISO/IEC 25010:2023** taxonomy (where *Interaction Capability* replaces *Usability* and *Flexibility* replaces *Portability*) and focuses on characteristics directly observable by teachers and parents during portal use, excluding developer-internal characteristics (e.g., *Maintainability*, *Compatibility*).
- State the 5-point Likert scale (`5 = Strongly Agree`, `4 = Agree`, `3 = Neutral`, `2 = Disagree`, `1 = Strongly Disagree`, plus `N/A` if unable to assess), the **equal-interval (`0.80`) verbal interpretation scale**, and the target benchmark of $\ge 4.00 / 5.00$ ([PRD.md §11](../../PRD.md)):
  - `4.21–5.00`: *Strongly Agree / Very Satisfactory*
  - `3.41–4.20`: *Agree / Satisfactory*
  - `2.61–3.40`: *Neutral / Moderately Satisfactory*
  - `1.81–2.60`: *Disagree / Fair*
  - `1.00–1.80`: *Strongly Disagree / Poor*
- Summarize the **respondent profile** (`N = 30`, collected November 26 – December 7, 2026; `100%` completion across all `18` items with `0` `N/A` entries; Cronbach's $\alpha = 0.95$):
  - **Role:** `18` Teachers (`60.0%`) and `12` Parents/Guardians (`40.0%`).
  - **Device Used:** `29` Mobile Phones (`96.7%` — `17` Teachers, `12` Parents/Guardians) and `1` Tablet (`3.3%` — `1` Teacher).
  - **Browser Used:** `22` Chrome (`73.3%` — `13` Teachers, `9` Parents/Guardians) and `8` Safari (`26.7%` — `5` Teachers, `3` Parents/Guardians).
- **Attach:** **Table 5.1** (*Respondent Profile and 5-Point Likert Verbal Interpretation Scale*).

### Paragraph 2 — Software Quality Results Across Characteristics & Respondent Groups *(Results)*
- Present the **overall grand mean** across all six ISO/IEC 25010:2023 characteristics (equal weight per characteristic): **`4.63` (`SD = 0.38`)** — *Strongly Agree / Very Satisfactory* (18-item overall mean: **`4.64`**, `SD = 0.35`), exceeding the `4.00` benchmark across every characteristic.
- Report the mean, respondent-level standard deviation (`SD`), role-group breakdown, and verbal interpretation for each characteristic (all rated *Strongly Agree / Very Satisfactory*):
  - **Security (`SE1–SE2`):** `4.75` (`SD = 0.39`) — Teachers `4.69` (`SD = 0.42`), Parents `4.83` (`SD = 0.33`) *(highest-rated characteristic)*.
  - **Flexibility (`FL1`):** `4.67` (`SD = 0.55`) — Teachers `4.72` (`SD = 0.46`), Parents `4.58` (`SD = 0.67`).
  - **Reliability (`RE1–RE3`):** `4.64` (`SD = 0.37`) — Teachers `4.63` (`SD = 0.41`), Parents `4.67` (`SD = 0.32`).
  - **Functional Suitability (`FS1–FS3`):** `4.62` (`SD = 0.38`) — Teachers `4.57` (`SD = 0.42`), Parents `4.69` (`SD = 0.30`).
  - **Interaction Capability (`IC1–IC8`):** `4.62` (`SD = 0.37`) — Teachers `4.65` (`SD = 0.41`), Parents `4.58` (`SD = 0.31`).
  - **Performance Efficiency (`PE1`):** `4.50` (`SD = 0.57`) — Teachers `4.56` (`SD = 0.62`), Parents `4.42` (`SD = 0.51`) *(lowest-rated characteristic, still well above `4.21`)*.
- Highlight strong consensus across stakeholder groups: **Teachers (`4.64`, `SD = 0.42`)** and **Parents/Guardians (`4.63`, `SD = 0.31`)** rated the system virtually identically overall. Across all `540` total item responses (`30 × 18`), `346` (`64.1%`) were `5` (*Strongly Agree*), `191` (`35.4%`) were `4` (*Agree*), only `3` (`0.6%`) were `3` (*Neutral*), and `0` (`0.0%`) were `2` (*Disagree*) or `1` (*Strongly Disagree*).
- **Attach:** **Table 5.2** (*ISO/IEC 25010:2023 Software Quality Evaluation Summary by Characteristic and Respondent Group*) and **Figure 5.1** (*Mean Ratings Across ISO/IEC 25010:2023 Characteristics Compared Against the 4.00 Target Benchmark*).

### Paragraph 3 — Sub-Characteristic Item Breakdown & Open-Ended Feedback *(Results)*
- Summarize item-level patterns across all `18` sub-characteristics (every item achieved an overall mean between `4.47` and `4.80`, *Strongly Agree / Very Satisfactory*):
  - **Highest-rated items:** `SE1 Confidentiality` (`4.80`, `SD = 0.41`; `24/30` rated `5`), followed by `FS1 Completeness` (`4.73`, `SD = 0.45`), `IC7 User assistance` (`4.73`, `SD = 0.45`), and `RE2 Availability` (`4.73`, `SD = 0.45`), then `IC1 Appropriateness recognizability`, `RE3 Recoverability`, and `SE2 Authenticity` (all `4.70`, `SD = 0.47`).
  - **Relatively lower items:** `IC4 User error protection` (`4.47`, `SD = 0.57` — Teachers `4.67` vs. Parents `4.17`, the only subgroup item mean in the `3.41–4.20` *Agree / Satisfactory* band), `PE1 Time Behavior` (`4.50`, `SD = 0.57`), `FS3 Appropriateness` (`4.50`, `SD = 0.51`), and `RE1 Faultlessness` (`4.50`, `SD = 0.51`). Note that the only three `Neutral` (`3`) ratings in the entire dataset occurred on `PE1` (`1` Teacher), `IC4` (`1` Parent), and `FL1` (`1` Parent).
- Report thematic findings from the **open-ended problem and recommendation items** (anonymized in compliance with RA 10173):
  - **`19 / 30` (`63.3%`)** respondents (`13` Teachers, `6` Parents) reported no problems or provided positive remarks (e.g., *"Been using this without a hassle"*, *"None because it was good"*, *"Goods ra siya"*).
  - **`11 / 30` (`36.7%`)** respondents (`5` Teachers, `6` Parents) contributed constructive themes (`12` total mentions, as one teacher noted both scanning and pencil type):
    1. **Mobile worksheet capture & scanning angle sensitivity (`7 / 30`, `23.3%` — `3` Teachers, `4` Parents):** difficulty aligning the phone camera angle for server acceptance, especially on Android devices (e.g., *"need to find a good angle for the server to acknowledge or read it"*, *"Scanning struggle with android phones"*, *"lisod e scan sa akong camera"*).
    2. **Pencil contrast / writing instrument guidance (`2 / 30`, `6.7%` — `2` Teachers):** suggested standardizing darker pencils (specifically *Mongol #2*) so student strokes remain legible during scanning.
    3. **Isolated interface, onboarding, and network remarks (`3 / 30`, `10.0%`):** mobile font size perceived as slightly small with a suggestion to add slightly more color while commending clear scoring (`1` Parent), account sign-in/sign-up difficulty (`1` Parent), and external internet connectivity (`1` Teacher).
- **Attach:** **Table 5.3** *(optional / Appendix)* (*Item-Level ISO/IEC 25010:2023 Evaluation Summary Across All 18 Sub-Characteristics, N = 30*).

### Paragraph 4 — Discussion: Linking Quality Ratings to System Evidence, Capture Friction & Future Improvements *(Discussion)*
- **Tie quantitative strengths to concrete system architecture and UX evidence** ([PRD.md](../../PRD.md), [ARCHITECTURE.md](../../ARCHITECTURE.md), [DESIGN.md](../../DESIGN.md), [SECURITY.md](../../SECURITY.md)):
  - **Security (`4.75`, highest):** directly reflects Supabase PostgreSQL Row-Level Security (RLS) enforcing child-only parent access (`SE1 = 4.80`), Supabase Auth credential rejection (`SE2 = 4.70`), Draft → Released assessment gating, and unconditional server-side EXIF stripping (RA 10173 compliance).
  - **Flexibility (`4.67`):** confirms that the mobile-responsive Next.js web application works seamlessly across real-world mobile devices (`96.7%` smartphones, `3.3%` tablet) and both Chrome (`73.3%`) and Safari (`26.7%`) without requiring native app installation.
  - **Reliability (`4.64`):** supported by persistent cloud-backed state recovery across browser sessions (`RE3 = 4.70`), hosted availability on Vercel/Railway/Supabase (`RE2 = 4.73`), and fail-fast quality-gate persistence of rejected uploads (`RE1 = 4.50`).
  - **Functional Suitability (`4.62`) & Interaction Capability (`4.62`):** reflects complete role-specific Teacher and Parent workflows (`FS1 = 4.73`), legible typography/zoom adaptability (`IC7 = 4.73`), clear visual progress and plain-language diagnostic notes (`IC1 = 4.70`, `IC2 = 4.67`), and straightforward portal navigation (`IC3 = 4.63`, `IC8 = 4.63`).
  - **Performance Efficiency (`4.50`):** validates that single-worker, synchronous in-process OpenCV + MobileNetV2 CPU inference returns results within an acceptable single-session window at pilot scale, though upload/processing latency on mobile networks explains why it ranked lowest among the six characteristics.
- **Triangulate relative dips with qualitative feedback and earlier sections:**
  - Connect the **`7` camera/scanning comments** and **`2` pencil-type comments** directly to the slightly lower scores in `PE1` (`4.50`), `RE1` (`4.50`), and `FS3` (`4.50`), as well as Section 3's end-to-end capture variance: strict fail-fast quality-gate checks (resolution, blur, ruling visibility) intentionally guard assessment validity (Section 1), but introduce retake friction on budget Android cameras, off-angle captures, or faint pencil strokes.
  - Explain the Parent vs. Teacher gap on `IC4 User error protection` (`4.17` vs. `4.67`) via differing task exposure: teachers routinely interact with multi-field activity/student forms that trigger inline validation, whereas parents primarily review results or upload single photos (with one parent noting initial sign-in/sign-up friction).
- **Study limitations & targeted future improvements:**
  - Acknowledge scope limits transparently: `N = 30` end-users evaluated predominantly on mobile phones (`29/30`; no desktop evaluators) and restricted to the six end-user-observable ISO/IEC 25010:2023 characteristics (excluding external IT expert evaluation of *Maintainability* and *Compatibility*).
  - Translate evaluator feedback into four concrete next-step enhancements: (1) an interactive in-app camera alignment/framing overlay with real-time angle, lighting, and focus feedback tailored for Android browsers; (2) standardized worksheet pencil guidance (e.g., Mongol #2) paired with enhanced low-contrast stroke preprocessing; (3) slight mobile typography/visual-accent refinements and streamlined parent account onboarding; and (4) a follow-up technical evaluation with IT experts covering *Maintainability* and desktop/cross-browser *Compatibility*.

---

## Attachments Checklist

| Label | Type | What It Shows | Source |
|---|---|---|---|
| **Table 5.1** | Profile & Scale Table | Respondent breakdown (`N = 30`: `18` Teachers, `12` Parents/Guardians; devices & browsers) + equal-interval (`0.80`) 5-point Likert verbal interpretation scale | ISO/IEC 25010:2023 survey responses (`Form Responses 1`) |
| **Table 5.2** | Evaluation Summary Table | Mean, respondent-level SD, Teacher vs. Parent breakdown, and verbal interpretation for all 6 ISO/IEC 25010:2023 characteristics + overall grand mean (`4.63`, `SD = 0.38`) | ISO/IEC 25010:2023 survey responses (`N = 30`) |
| **Figure 5.1** | Horizontal / Grouped Bar Chart | Visual comparison of mean ratings across all 6 ISO/IEC 25010:2023 characteristics (Overall + Teacher vs. Parent) against the `4.00` benchmark | Generated from Table 5.2 |
| **Table 5.3** *(optional / Appendix)* | Item-Level Breakdown | Mean, SD, Teacher vs. Parent means, rating frequencies (`5/4/3/2/1`), and interpretation across all 18 sub-characteristics (`FS1–FL1`) | ISO/IEC 25010:2023 survey responses (`N = 30`) |
