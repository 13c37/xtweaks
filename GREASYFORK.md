**six tweaks for x (twitter) in one script, each with its own switch.** works on the new x layout (x-web) and the old one.

<img src="https://raw.githubusercontent.com/13c37/xtweaks/main/docs/demo-phone.webp" width="500" alt="demo: drag a row of photos on x with the mouse, click one to open it big in the photo viewer and scroll to the next, save all 20 photos with one click, copy a link that embeds, and set the volume of a video with the mouse wheel">

<sub>demo artwork: @hex_termina, video: @eternalaira</sub>

### photo viewer
- **click a photo**: every photo of the post in original size, one below the other
- **j** / **k**: next, previous
- **s**: size · **d**: download · **z**: zip · **c**: copy as png · **b**: background · **esc**: close

### drag photo carousels
- drag a row of photos in a post with the mouse, like swiping on a phone. works with the photo viewer on or off, new layout only

### download button
- **one click** per post with media: photos in original quality, videos in the highest bitrate, gifs as real `.gif` or x's `.mp4`
- quoted posts included, file names and subfolders by your own template

### embed links
- **share, copy embed link**: copies a vxtwitter.com link, so the post shows up in discord, telegram and co
- **ctrl + c** on a focused post does the same
- **star on gifs**: copies the bare gif instead of the post, ready for discord's gif favourites
- other domains: fixupx.com, o.fixupx.com or your own

### video sound
- **scroll** over a video's volume button or slider: louder or quieter, 1–5 or 10 % per step
- anywhere else the wheel scrolls as usual
- **sound while scrolling** (off by default): the video on screen plays with sound, one at a time

### hide posts
- hides ads, suggestions, reposts, replies from blue-check accounts, ai-generated and paid posts, and posts with words you pick (plain or `/regex/`)
- every filter is **off** until you switch it on. only your screen changes: no blocking, no muting, no requests
- hidden posts disappear or leave one line with the reason and a **show** button
- suggestions and ai / paid labels work on the new layout only

<img src="https://raw.githubusercontent.com/13c37/xtweaks/main/docs/settings.webp" alt="the xtweaks settings panel" width="300">

### usage
- settings: **scripts** in x's more menu (or the userscript manager menu → **settings**). type to search them. switching a tweak on or off takes effect after reloading x
- the download button sits in a post's action bar
- **click** a photo → all originals on one page · **alt + click** → one per page · **shift + click** → download it

### want only one tweak?
the single scripts stay maintained: [xembed](https://greasyfork.org/en/scripts/610190-xembed), [xsave](https://greasyfork.org/en/scripts/610085-xsave), [twOpenOriginalImage](https://greasyfork.org/en/scripts/606352). if one of them is installed too, only one of the two does the work, so nothing runs twice; the settings panel says so when it is the single script.

### credits
the photo viewer is **furyu**'s twOpenOriginalImage ([support furyu](https://memo.furyutei.com/about#send_donation)), with versions by coxxs; maintained by 13c37.

source, changelog & bug reports: [github.com/13c37/xtweaks](https://github.com/13c37/xtweaks)
