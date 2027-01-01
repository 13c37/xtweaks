# settings panel

one look and one behaviour for the settings window of every script (xtweaks, xembed, xsave, twOpenOriginalImage), so they read as one set. xtweaks, xembed and xsave share the same panel code with their own css prefix; twOpenOriginalImage restyles its gm_config window to the same layout. a change here goes to all four in the same round.

## layout

```
┌────────────────────────────────────────────────┐
│ xtweaks v0.8.0          [ search settings ]  ✕  │  header
├────────────────────────────────────────────────┤
│ hide posts                            ⌄  [ ◯ ]  │  a tweak: the name opens it,
│ hides ads, reposts                              │  the switch turns it on or off
│ ┌────────────────────────────────────────────┐ │
│ │ download button                   ⌃  [ ◯ ] │ │  an open tweak is a raised block,
│ │ files                                      │ │  its name stays in sight
│ │ label                              [ ◯ ]   │ │
│ │ label                             value ▾  │ │
│ └────────────────────────────────────────────┘ │
├────────────────────────────────────────────────┤
│ original author furyu · website · donate        │  footer (credits: forks only)
│ reset to defaults            maintained by 13c37 │
└────────────────────────────────────────────────┘
```

- **header**: top left the script's name, a link to its github repo, with `v<version>` next to it, muted, on the same baseline. then the search, top right the close button.
- **overview**: all tweaks on one screen, closed: name, one line, switch. ordered as people meet them: the feed (hide posts), what is in it (photos, video), taking something out of x (download, embed links). any number can be open at once.
- **the line under a name** says what the tweak does, or what it does right now where that isn't obvious (`summary`): a filter that is on with nothing chosen says so.
- **two levels at most**: a tweak and its settings, in small groups with a muted heading. a tweak without settings has nothing to open; its row is the switch.
- **a tweak its single script already does** (xsave, xembed or twOpenOriginalImage is installed too and ran first) has no switch and no settings here, as they would do nothing. its line says which script does it.
- **one column.** settings are read top to bottom; two columns break that order and end at different heights (microsoft, android and material all lay settings out in one column with a max width).
- **footer**: bottom left `reset to defaults`, muted, bottom right `maintained by 13c37`, the name a link to github.com/13c37. when a reload is due, `reload x to apply` takes that place. a fork of someone else's script (twOpenOriginalImage) puts the original author's credits on a line above, on the left.
- **a single script** has one tweak: no search, no overview, its groups directly in the body.
- no save button and no second close button (see behaviour).

## search

- it has the focus when the panel opens (not on touch screens, where it would only bring up the keyboard), and typing anywhere outside a text field goes to it.
- shows matching settings under their tweak's name, as you type. every word has to match, in any order, from the start of a word: `ad` finds ads, not download.
- looks at the tweak's name, the group, the label, its hint and the options, plus other words for the same thing (`SAME_WORDS` in `src/core.js`): retweet, tweet, image, verified, dm.
- enter or arrow down goes to the first setting found. esc clears the search, a second esc closes the panel.
- finds settings that are hidden because another one makes them useless, greyed out.

## behaviour

- **changes save as they are made.** the panel is mostly switches, and a switch is expected to act at once; mixing switches with a save button leaves people unsure what has applied (nn/g toggle-switch guidelines; primer: one saving pattern per form). text fields save as you type. x's own settings work the same way.
- **opening reads the stored settings again.** another tab may have saved since the page loaded; without it the next change here would write the old values back. the values also take effect as if they had been changed here. two panels open at the same time stay last write wins.
- **a setting that does nothing with the others as they are is hidden** (`sync`), and comes back in its place. the settings of a tweak that is switched off stay in sight, greyed out.
- a change that needs a reload says so with a button in the footer, and once more in a toast when the panel closes ("reload x to apply"). switching a tweak back to what the page runs with takes the button away.
- **reset asks twice**: it applies at once, so the first click turns it into `click again to reset`, in red, for 3 seconds.
- esc, the close button and a click on the mask close it; nothing is lost, everything is saved already.
- opening one script's panel closes any other (`13c37:settings-open`).
- `role="dialog"`, `aria-modal`, labelled by the title; focus moves into the panel on open and tab stays inside it; every control shows a visible focus ring; a tweak's name is a button with `aria-expanded`.

## sizes and style

- one colour: text, switches and focus rings are the same near-white (dark) or near-black (light), everything else a shade of grey. red only while reset asks. dark `#0b0a09`, light `#fff`, following x's theme while the window is open. everything lowercase.
- width `min(560px, 100vw - 32px)`, 16px corners, a dark mask (black, 55 %) behind it. it hangs 10vh from the top instead of being centred, so it doesn't jump when a tweak opens or the search shortens it.
- header 56px, footer at least 48px; both solid with a 1px divider. no lines between tweaks. no see-through panel, no translucent bars: text under text is hard to read.
- name 17px bold, version 13px muted. tweaks at least 64px high, settings at least 44px: label left (key word first, says what "on" means), control right, 16px gap. targets are 24px or more (wcag 2.2), except a setting's switch, where the whole row is the target.
- a row that leads to a page is a link row: label and hint left, `open` right, the whole row is the link and opens in a new tab.
- switches 40×24 for a tweak, 34×20 for a setting. a select reads as its plain value with a small arrow. text fields 230px wide, 10px corners.
- motion is 150 ms and only where something changes; none with reduced motion.

## small screens

- up to 600px wide the window fills the screen (no corners, no margin), like a full-screen dialog on a phone, with the footer at the bottom.
- there, rows with a text field stack: label on top, the control full width below.
- footer items wrap instead of overflowing.

## sources

- nn/g, accordions on desktop: https://www.nngroup.com/articles/accordions-on-desktop/
- nn/g, toggle-switch guidelines: https://www.nngroup.com/articles/toggle-switch-guidelines/
- linear, a calmer interface: https://linear.app/now/behind-the-latest-design-refresh
- primer, saving: https://primer.style/ui-patterns/saving
- microsoft, guidelines for app settings: https://learn.microsoft.com/en-us/windows/apps/design/app-settings/guidelines-for-app-settings
- apple, sidebars: https://developer.apple.com/design/human-interface-guidelines/sidebars
- android, settings: https://developer.android.com/design/ui/mobile/guides/patterns/settings
- material, full-screen dialogs: https://m2.material.io/components/dialogs
- w3c, dialog (modal) pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialogmodal/
- w3c, target size (minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum
