# settings panel

one look and one behaviour for the settings window of every script (xtweaks, xembed, xsave, twOpenOriginalImage), so they read as one set. xtweaks, xembed and xsave share the same panel code with their own css prefix; twOpenOriginalImage restyles its gm_config window to the same layout. a change here goes to all four in the same round.

## layout

```
┌────────────────────────────────────────────────┐
│ xtweaks v0.3.3                              ✕  │  header
├────────────────────────────────────────────────┤
│ section                                         │
│ label                                   [ ◯ ]   │  one column,
│ label                             [ select ▾ ]  │  the only part that scrolls
├────────────────────────────────────────────────┤
│ original author furyu · website · donate        │  footer (credits: forks only)
│ reset to defaults            maintained by 13c37 │
└────────────────────────────────────────────────┘
```

- **header**: top left the script's name, a link to its github repo, with `v<version>` next to it, muted, on the same baseline. top right the close button. twOpenOriginalImage keeps its theme button left of it.
- **body**: one column. settings are read top to bottom; two columns break that order and end at different heights (microsoft, android and material all lay settings out in one column with a max width).
- **footer**: bottom left `reset to defaults` in red, bottom right `maintained by 13c37`, the name a link to github.com/13c37. a fork of someone else's script (twOpenOriginalImage) puts the original author's credits on a line above, on the left.
- no save button and no second close button (see behaviour).

## behaviour

- **changes save as they are made.** the panel is mostly switches, and a switch is expected to act at once; mixing switches with a save button leaves people unsure what has applied (nn/g toggle-switch guidelines; primer: one saving pattern per form). text fields save as you type. x's own settings work the same way.
- **opening reads the stored settings again.** another tab may have saved since the page loaded; without it the next change here would write the old values back. the values also take effect as if they had been changed here. two panels open at the same time stay last write wins.
- a change that needs a reload says so once, in a toast when the panel closes ("reload x to apply").
- **reset asks twice**: it applies at once, so the first click turns it into `click again to reset` for 3 seconds.
- esc, the close button and a click on the mask close it; nothing is lost, everything is saved already.
- opening one script's panel closes any other (`13c37:settings-open`).
- `role="dialog"`, `aria-modal`, labelled by the title; focus moves into the panel on open and tab stays inside it; every control shows a visible focus ring.

## sizes and style

- width `min(600px, 100vw - 32px)` (x's dialogs are 600px), height at most the viewport minus 32px, 16px corners, x's modal mask behind it.
- header 53px; header and footer are solid with a 1px divider. no see-through panel, no translucent bars: text under text is hard to read.
- name 17px bold, version 13px muted. footer 13px, muted links underlined on hover; the donate link is the only coloured one.
- rows at least 44px high, label left (key word first, says what "on" means), control right, 16px gap. targets are 24px or more (wcag 2.2).
- a row that leads to a page is a link row: label and hint left, `open` in the accent colour right, the whole row is the link and opens in a new tab.
- switches 44×24 in x blue; text fields and selects 230px wide, 6px corners, blue border and ring on focus.
- colours follow x's theme (dark or light) while the window is open. everything lowercase.

## small screens

- up to 600px wide the window fills the screen (no corners, no margin), like a full-screen dialog on a phone.
- there, rows with a text field or select stack: label on top, the control full width below.
- footer items wrap instead of overflowing.

## sources

- nn/g, toggle-switch guidelines: https://www.nngroup.com/articles/toggle-switch-guidelines/
- primer, saving: https://primer.style/ui-patterns/saving
- microsoft, guidelines for app settings: https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings
- android, settings: https://developer.android.com/design/ui/mobile/guides/patterns/settings
- material, full-screen dialogs: https://m2.material.io/components/dialogs
- w3c, dialog (modal) pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialogmodal/
- w3c, target size (minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum
