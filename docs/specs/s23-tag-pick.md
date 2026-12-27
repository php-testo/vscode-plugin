# Spec S23: a picked suggestion becomes a tag at once

| | |
|---|---|
| Version | 0.1 |
| Date | 2026-12-28 |
| Status | Approved |
| Approved by | the lead, under the person's delegation, 2026-12-28 (#776): «S23 v0.1 approved, under the person's full delegation (project overlay). Q1: yes, keep the datalist and add the tag on a pick. If the pick check fails, S23 v0.2 brings an own suggestion list like IDEA's popup. The pick check runs as a unit or happy-dom test plus CI test:extension, never test:extension on this machine.» |
| Item | #776 |
| Amends | none: `S14:` 22, `S11:` 14 and `S20:` 6–8 say what a field offers, not how a pick is added |

Prefixes:

| Prefix | Source |
|---|---|
| `K:` | IDEA plugin `github.com/j-plugins/testo-plugin` @ `922ffea`, folder `src/main/kotlin/com/github/xepozz/testo/`; `PSR:` is `src/phpstorm/kotlin/com/github/xepozz/testo/phpstorm/tests/run/` |
| `V:` | this extension, `1.x` @ `5adfe1d` |
| `S11:` `S14:` `S20:` | `docs/specs/s11-run-configurations.md` 0.5, `s14-run-presets.md` 0.7, `s20-filters-and-group-names.md` 0.3 |

## Goal

The person asked (#776, their words on the item, paraphrased): in the filter fields, a click on an offered type, suite or group should make its tag at once, not wait for Enter.

## Scope

**In scope:** every tag field that offers values: the Settings view's Types, Suites, Groups and Exclude groups, and the run configuration form's Type, Suite, Group, Exclude group and coverage Reports.

**Out of scope:** what a field offers (`S20:` 6–7, `S11:` 14); the form's single-value fields.

## Assumptions

1. Both fields offer their values through a native `<datalist>`, and the webview runs in VS Code's Chromium. When the user picks an option, Chromium sets the value and fires `input` with `inputType` `insertReplacementText`; typing fires `insertText`. Not verified for VS Code's Electron. A unit test pins the handler, and an extension test cannot reach a webview's DOM, so the release check by the person is where it is first seen; if it fails, v0.2 brings Q1's other way.
2. IDEA adds a picked name at once: Groups have a «+» button whose popup adds the chosen row (`K:tests/run/TestoTagsField.kt:86-90,103-129`), and it lists only names not yet in the field (`:113`). Type and Suite there have no suggestions, only a field where Enter adds (`:92-101`; `PSR:TestoTestRunConfigurationEditor.kt:38-53`).

## Current state (from the code)

- Settings view: a tag field is tags, an input and a `<datalist>` of the row's choices; a tag is added only on Enter (`V:media/settings/rows.ts:154-193`). Types, Suites, Groups and Exclude groups carry choices (`V:src/form/model/sidebarFields.ts:118-121,192-214`).
- Form: the same with `offers` or `options` (`V:media/form/fields.ts:122-170`): Type, Suite, Group, Exclude group (`V:src/form/model/fields.ts:105-129`) and coverage Reports (`:168-175`).
- Neither field leaves out a value that is already a tag; the datalist offers it again (`V:media/settings/rows.ts:178-183`, `V:media/form/fields.ts:154-159`).
- DOM tests add tags with Enter only (`V:test/unit/panel/dom/settings.test.ts:300-340`, `V:test/unit/panel/dom/form.test.ts:139`).

## Acceptance criteria

1. When the user picks an offered value in a tag field of the Settings view, the view shall add it as a tag and write the field at once, as Enter does, and clear the input.
2. When the user picks an offered value in a tag field of the run configuration form, the form shall add it as a tag at once, as Enter does, and clear the input.
3. While the user types, the field shall add no tag, even when the text equals an offered value; Enter shall still add any typed text, `!bench` and a name with a comma included (`S20:` 8).
4. While a value is already a tag of the field, the field shall not offer it, so it is not added twice.

## Changes

| Module | Change |
|---|---|
| `media/settings/rows.ts` | On `input` from a pick, add the value as on Enter; leave out current tags from the datalist (criteria 1, 3, 4). |
| `media/form/fields.ts` | The same (criteria 2–4). |
| shared webview helper | One rule for both fields: a pick is an `input` of type `insertReplacementText` whose value is an offered one (criteria 1–3). |

## Risks

- If Chromium in VS Code does not mark a pick (assumption 1), the datalist cannot tell a pick from typing, and Q1's other way applies.

## Open questions

1. **Keep the native datalist and add on a pick, or draw an own suggestion list?** Recommended: keep the datalist and add on `insertReplacementText`, after the stand check of S23.1; it is a small change in two files. If the check fails, an own list under the input, which adds a row on click or Enter, as IDEA's popup does, comes back as a new version. Why it matters: the size of S23.1 and criteria 1–3.

## Test plan

| Criteria | Test |
|---|---|
| 1, 3, 4 | `test/unit/panel/dom/settings.test.ts`: an `input` with `insertReplacementText` and an offered value posts the list with it; `insertText` posts nothing; a tag's value is not among the options. |
| 2–4 | `test/unit/panel/dom/form.test.ts`: the same for Suite and Group in the folder defaults and Reports. |
| 1, 2 | `test:extension` in CI keeps the Settings view and the form opening and writing tags. The release list: a mouse pick and an arrow-key pick add a tag in the Settings view and in the form; typing a full name does not (assumption 1). |

## Task slices (build order)

1. **S23.1, a pick adds a tag** (criteria 1–4): both fields and the tests above; no `test:extension` on this machine. Needs nothing.
