**four x (twitter) tweaks in one script, each with its own switch**: embed links for discord, a download button, an original-size photo viewer, and the mouse wheel on a video's volume. one settings panel for all of them.

<img src="https://raw.githubusercontent.com/13c37/xtweaks/main/docs/demo.webp" alt="demo: drag through the photos, open them in original size, step through the post with j and k, fit to width, copy a link that embeds, download every photo at once" width="800">

<sub>demo artwork: @hex_termina</sub>

<img src="https://raw.githubusercontent.com/13c37/xtweaks/main/docs/settings.webp" alt="the xtweaks settings panel" width="300">

**works on the new x layout** (the x-web redesign rolling out since november 2026) **and the old one.** nothing to set up.

### what you get
- **embed links**: x's **copy link** copies a vxtwitter.com link instead (or fixupx.com, o.fixupx.com, your own domain), so the post shows up in discord, telegram and co with text, photos and video. also ctrl + c on a focused post and an optional copy button
- **download button**: one button per post with media. photos in original quality, videos in the highest bitrate, gifs as real `.gif` (or x's `.mp4`), media of quoted posts, your own file names with subfolders
- **photo viewer**: click a photo to see all photos of the post in original size. **j** / **k** to step through, download one or all, zip, copy. drag photo carousels with the mouse
- **wheel on volume**: scroll over a video's volume button or slider to change the volume, like on youtube, in steps of 1–5 or 10 %
- **one switch per tweak**: turn off what you don't need

### usage
- settings: userscript manager menu → **settings**. switching a tweak on or off takes effect after reloading x
- share → **copy embed link** on any post, then paste
- the download button sits in a post's action bar
- **click** a photo → all originals on one page · **alt + click** → one per page · **shift + click** → download it
- in the viewer: **j** / **k** next / previous · **d** download · **z** zip · **c** copy · **s** size · **b** background · **esc** close

### want only one tweak?
the single scripts stay maintained: [xembed](https://greasyfork.org/en/scripts/610190-xembed), [xsave](https://greasyfork.org/en/scripts/610085-xsave), [twOpenOriginalImage](https://greasyfork.org/en/scripts/606352). if one of them is installed too, xtweaks leaves that tweak to it, so nothing runs twice.

### credits
the photo viewer is **furyu**'s twOpenOriginalImage ([support furyu](https://memo.furyutei.com/about#send_donation)), with versions by coxxs; maintained by 13c37.

source, changelog & bug reports: [github.com/13c37/xtweaks](https://github.com/13c37/xtweaks)
