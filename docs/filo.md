---
name: filo
description: The media player chrome worn over a page's own video or audio element, for mouse, touch, keyboard and a TV remote. Read before changing a key, the chrome's show and hide rules, the commit delay, the focus model, the menu, or before wiring a new player to it.
---

# filo

The thread a recording runs along. One player for juglar on
files.kelliher.info, the aguatv app, and the Fire TV's WebView. Shaped after
player.style's Sutro theme, dressed in gesso and fontpack: pixel icons, the
title in Jacquard, times in VT323, menus in Source Serif.

## Wearing it

On a page that is mostly a video:

```html
<!-- zanni:gesso -->
<!-- zanni:fontpack -->
<!-- zanni:filo -->
<video data-filo data-filo-title="Talk" src="talk.mp4"></video>
```

A media element carrying `data-filo` is attached at load: filo wraps it in a
`.filo` box and draws the chrome over it. `data-filo-keys="global"`,
`data-filo-autohide`, `data-filo-thumbnails` and `data-filo-boil="off"` set
the options below.

A page that loads items itself calls `attach`:

```js
const h = zanni.filo.attach(video, {
  globalKeys: true,
  title: 'Talk',
  duration: 3600,
  chapters: [{ start: 0, title: 'Opening' }, { start: 610, title: 'Q&A' }],
  qualities: [{ value: 'auto', label: 'Auto' }, { value: '720', label: '720p' }, { value: 'original', label: 'Original' }],
  quality: 'auto',
  thumbnails: '/media/talk/thumbs.vtt',
});
```

If the media element's parent carries `data-filo`, that element is the box and
nothing is wrapped. aguatv's full-viewport `#cast` is one. Pass `fill: true`
there so the picture fills the box. `detach()` removes everything filo added
and leaves the media element where it was found.

| option | default | |
|---|---|---|
| `globalKeys` | false | take keys at document level, for the TV or a page that is only a player |
| `autohide` | 2500 video, 0 audio | ms of idle play before the chrome fades; 0 never |
| `kind` | from the tag | `'audio'` draws the card even around a `<video>` |
| `title`, `chapters`, `duration` | | `duration` stands in until the media knows its own |
| `qualities`, `quality` | none | the Quality menu; hidden with fewer than two |
| `thumbnails` | none | WebVTT of `sprite.jpg#xywh=x,y,w,h` cues, relative to the VTT |
| `rate` | 1 | starting speed |
| `rates` | 0.75 to 3 | the Speed menu and `<` `>` |
| `step`, `big`, `fine` | 10, 30, 1 | skip sizes in seconds |
| `boil` | true | boil the paused centre cluster when the page carries boil |
| `fill` | false | picture fills the box, letterboxed |
| `docked` | false | start as the bottom bar |
| `waveform` | none | 1024 integers 0..255, the loudest sample per slice of the duration; the scrubber becomes the waveform |
| `session` | false | drive the lock screen through Media Session |
| `artwork` | the poster | artwork URL: the theater's square and the lock screen |
| `kicker` | none | a line above the theater's title, such as the show |
| `background` | none | `{ src, type }`: an audio source that takes over while the page is hidden |
| `bar` | false | theater mode: the picture with the bar's controls under it, never hiding. Fullscreen from it is the ordinary overlay player |

The page owns the media element: its `src`, hls.js, the poster, saving the
position, and switching quality. filo never calls `play()` unless asked:
attaching does not start anything.

## The handle

| call | does |
|---|---|
| `toggle()` | play or pause |
| `skip(s)` | move by s seconds; repeats inside 400 ms add up and commit once |
| `seekTo(s)`, `seekFraction(f)` | seek now |
| `chapter(dir)` | -1 or +1; back within 3 s of a chapter's start goes to the one before |
| `showBar(bool)` | show or hide the chrome |
| `stop()` | pause, close menus, hide, fire `filo:stop` |
| `rate(r)` | set the speed |
| `mute()` | toggle mute |
| `fullscreen(bool?)` | the box goes fullscreen; iOS falls back to the video's own |
| `dock(bool?)` | become the bottom bar, or come back |
| `pip(bool?)` | the browser's picture in picture for the video |
| `globalKeys(bool)` | change the key scope after attach |
| `menu(bool?)`, `help(bool?)` | the settings menu, the key list |
| `setItem({title, chapters, duration, kind, thumbnails, qualities, quality, waveform})` | describe a new item |
| `setQualities(list, current)` | replace the Quality menu |
| `focus()` | focus the scrubber, so OK and Space reach the player |
| `detach()` | undo everything |
| `shown`, `open`, `docked`, `root`, `media` | chrome showing; a menu or help showing; docked; the box; the element |

Events bubble from the box: `filo:seek {from, to}` once per committed seek,
`filo:bar {shown}`, `filo:quality {value}`, `filo:rate {rate}`,
`filo:fullscreen {on}`, `filo:sleep {mode, fired}`, `filo:stop`, `filo:dock {on}`,
`filo:expand`, `filo:pip {on}`. Position and
duration are the media element's own `timeupdate` and `durationchange`.

On `filo:quality` the page switches: hls.js `currentLevel`, a rung's playlist,
or the original at the same time, then `setQualities` if the list changed.

## What shows when

| state | chrome |
|---|---|
| paused | title, centre cluster (-10, play, +10) and the bottom bar |
| playing, pointer moving, touch or a key | the bottom bar only |
| playing, idle for `autohide` | nothing; the cursor hides too |
| playing, pointer leaves the box, or focus leaves it | nothing, at once |
| menu or help open, a drag, a held key | stays |

The bottom bar is the scrubber and one row: play, -10, +10, volume, time,
chapter, the settings menu (⋮) and fullscreen. Under 520px the skips and the
chapter drop out of the row.

Hiding is opacity with `pointer-events: none`, never `display` or
`visibility`, so focus survives it and a hidden bar takes no tap.

The volume is a small speaker sign. A tap opens mute and the level above it;
another tap on it, a tap elsewhere or Escape closes them. Where the page may not
set the volume (iOS), the sign mutes at once.

Audio has no picture to cover, so it is a card that never hides: title,
chapter, scrubber, elapsed and remaining, and a row of volume, -10, play, +10
and the menu.

## Theater

Audio with `bar: true` is the theater: a panel in the page, laid out as
the owner's mockup (files.kelliher.info/7d/zanni/filo-theater-mockup.png). A 220px
square of artwork on the left, then the kicker (`kicker`, mono, muted), the
title in the display face, the chapter, the waveform as the scrubber, elapsed
and remaining, -30 -10 play +10 +30, and a row of chips: speed, sleep, the
menu, and collapse, which docks. On a phone the artwork is 140px and sits on
top. Without `artwork` the square carries the title's first word as a mark.
Video with `bar: true` keeps the bar under the picture.

## Waveform

With `waveform`, the scrubber is the sound: 3px pixel bars with 1px gaps,
each the loudest of its share of the bins, scaled by the square root so quiet
speech still shows. Played bars in the accent, the rest dimmed, the head a
3px ink line; the flag, the drag and one seek per gesture are as before. Audio
only: 48px in the audio card, 72px in the theater (56px on a phone). Video
never shows it, and the docked bar keeps its thin line.

It is drawn on two canvases only when the size or the data changes; per tick
only the lit canvas's clip moves. juglar computes the values at ingest and
serves them inline as `waveform` on `/api/item`.

## Lock screen and background

`session: true` hands the lock screen to filo through Media Session: title,
chapter as the artist, artwork from `artwork` or the video's poster, and play,
pause, seek back and forward, seek to, and previous and next chapter (when
there are two or more), each through filo's own actions. The position state
follows every seek, rate change and play or pause.

`background: { src, type }` keeps the sound going when the page is hidden,
which on an iPhone means locked: iOS pauses a hidden `<video>` but not an
`<audio>`. filo owns one `<audio playsinline>` and unlocks it inside the first
tap or key on the page (play then pause in the same gesture: iOS activates
each element separately, and visibilitychange carries no gesture). Hidden
while playing (or paused by the system in the last 1.5 s), filo starts the
audio at the video's time and pauses the video; visible again, the video
resumes from the audio's time. `pagehide` counts as hidden. One set of
controls, events and lock screen state throughout: `player.media` is the
element in charge, `player.background` says whether that is the audio, and
`filo:background` reports each change with `{ on, at }`. If the audio cannot
play, or `canPlayType` refuses `type`, nothing changes. `setItem` takes
`background` and `artwork` too. `player.unlock()` is there for a page that
starts playback from its own gesture.

## Docked

Spotify's pattern: the owner picked it over YouTube's corner window. `dock(true)`
turns the box into a bar along the bottom of the viewport, 64px on a phone and
72px elsewhere: the same `<video>` as a 16:9 tile (never re-created, so
nothing rebuffers), title and chapter, -10, play, +10, the time, volume, ⋮,
picture in picture, expand and close. The scrubber is a thin line along the
bar's top edge with the usual 44px hit area, and its flag opens above the bar.
Audio docks without a tile. Phones drop the skips, the time, volume, PiP and
the menu.

The box stays the page's element. Docking sets `position`, the insets, `height`,
`z-index` and `display` on it through the CSSOM and puts back whatever inline
values were there on undock, so a page's stylesheet must not use `!important`
on its box. `--filo-dock-height` is set on `<html>` in the same task, before
the bar paints, so a page pads its scroll containers by it without a jump.
`--filo-dock-z` (default 50) sets the bar's stacking.

Docked, filo takes no global keys: a gallery around it keeps its arrows,
Enter, Space and Escape. Keys still work with focus inside the bar. filo binds
no key to dock; the page decides when.

Expand, or a tap on the tile, fires `filo:expand` and nothing else: the page
routes to its watch view and calls `dock(false)`. Close is `stop()`.
`setItem` and a new `src` leave the dock alone, so a cast into a docked player
loads in place. The bar never hides itself.

## The scrubber

A drag or a held key moves the fill with it and shows a flag with the time,
the chapter and, given `thumbnails`, the frame. The seek happens once, on
release or 400 ms after the last repeat, because on files.kelliher.info every
seek is a Range request the lister authorises again. Hover shows the flag
without moving the fill.

The fill, the head and the flag move by transform, and the time text changes
inside `contain: strict` boxes sized once per duration, so a `timeupdate`
lays out nothing outside them.

## Menu

Speed, Quality, Sleep (15 to 60 minutes, or end of chapter), Chapters, and
Keyboard shortcuts. Arrows move through it, Right opens a submenu, Left or
Escape goes back, a click outside closes it without also playing.

## Keys

| key | does |
|---|---|
| Space, Enter, MediaPlayPause, keyCode 179 | play / pause |
| h l, ArrowLeft ArrowRight | -10 / +10 s |
| H L, Shift+Arrow, MediaRewind MediaFastForward | -30 / +30 s |
| Alt+h Alt+l, Ctrl+h Ctrl+l | -1 / +1 s |
| 0 to 9 | jump to 0 to 90 percent |
| ^ Home, $ End | start, end |
| [ PageUp, ] PageDown | previous, next chapter |
| < > | slower, faster |
| m | mute |
| f | fullscreen |
| ? | the key list |
| ArrowUp, ArrowDown | show, hide the chrome |
| Escape | close help, step out of a submenu, close the menu; otherwise the page's |

`?` lists these from the same table the help dialog renders.

Ctrl+h and Ctrl+l belong to most browsers (history, address bar) and Alt+h
opens Firefox's Help menu. Both are bound; Alt is the one the owner accepted, and
whether a browser lets a page have either is unmeasured. Alt matches on
`e.code`, because on a Mac Alt+h types a character.

Without `globalKeys` keys act only while focus is inside the box. Either way a
key typed into an input, textarea, select or editable element is text, and
Space or Enter on a focused button or link is that control's.

## Focus

The scrubber is `role=slider` with `aria-valuetext` like
`1:23:45 of 10:02:00, Una voce poco fa`, and the first stop in the box. Arrows
on it seek and never move focus, so a D-pad has one stop in practice. The row's
buttons are Tab stops for a keyboard. The centre cluster is for pointers and
takes no focus.

## TV

Measured on Fire OS 7, Amazon WebView 138: the D-pad arrives as Arrow*, OK as
Enter, MediaRewind and MediaFastForward as `e.key`. Play/pause arrived as
`MediaPlayPause` or keyCode 179, so both are matched. Back never reaches the
page: the shell calls `stop()`. The WebView will not pass 138 without a
sideload, so nothing here needs a newer Chromium.

## CSP

No inline script, no `innerHTML`, no `eval`, no style attributes in markup.
Icons are SVG elements built with `createElementNS`; positions are set
through the CSSOM. zanni-check asserts it.

## Cost

The only filter is boil on the paused centre cluster, a sibling of the bar,
and only when the page carries boil and `boil` is not false. Nothing in the
bar or its ancestors is filtered: the fill moves four times a second.

## Subtitles (0.23.0)

`attach(video, { itemId, subtitles, subtitleMode })` and `setItem` accept
`subtitles: [{ id, language, label, src, hls?: { groupId, name } }]`.
The caller supplies the source key/revision identity, not a rendition identity.
Only same-origin HTTP(S) src URLs are accepted. Off is the initial choice,
regardless of default/forced metadata. The thumbnail VTT parser is not used.

`setSubtitle(id|null)` selects an offered track or Off and returns false for
an unknown id. `subtitle`, `subtitles`, `itemId`, `subtitleState` and
`subtitleMode` are readable. The public list contains ids/languages/labels,
not URLs. A different itemId clears selection. Older callers omitting itemId
clear subtitle state on every setItem. A same-item metadata update preserves
selection if the track remains offered. Docking and setQualities do not change
it. Cues keep source-time timestamps; the backend must align every rendition.

Sidecar mode creates native track elements. Native mode creates none: the
source's HLS master must publish EXT-X-MEDIA subtitle groups and each variant
must reference them with SUBTITLES. `setSubtitleMode('native'|'sidecar')` switches
between them without discarding selection. Native entries match language and
hls.name against one native TextTrack; ambiguous/missing tracks are not guessed.
Native tracks are only ready after cues are observable. Actual AVPlayer and
FireTV rendering still need device observation; a JS menu check does not prove
those platforms work.

`filo:subtitle {itemId,id}` reports user choices, including a native chooser.
Programmatic setSubtitle does not echo a user command. State changes emit
`filo:subtitlestate {itemId,id,state}`: off, loading, ready, error or suppressed.
Failed loads display an unavailable message and emit
`filo:subtitleerror {itemId,id,reason}`. Background audio suppresses rendering,
retaining selection for the same item; returning to video restores it. Detach
removes filo-owned tracks and restores native track modes it changed.

Cast messages carry action=subtitle, itemId, value=id|null. The receiver must
refuse missing/stale item identity and unknown ids; it obtains descriptors from
the trusted item's API, never from a remote-control URL. Its reported state
contains the accepted selection and load state. The bacchetta remote accepts
these fields through setNow and exposes Off plus the named tracks, emitting
an item-scoped bacchetta:control. It waits for receiver state rather than
claiming a sent command has loaded captions.

## TV control focus (0.23.1)

`tvKeys: true` gives D-pad arrows a focus path: Up reaches the scrubber,
Down enters the button row, Left/Right move between row buttons, and Enter
activates the focused button. On the scrubber, Left/Right still seek. Down
from the button row hides controls. Focused TV chrome stays visible until
explicitly hidden; pointer use restores ordinary auto-hide behavior. Desktop
keyboard shortcuts are unchanged when tvKeys is false.

`controls(bool?)` shows/hides the controls (omission toggles), focuses the
scrubber when shown, and releases its focus when hidden. `key(key)` dispatches
a remote D-pad/Enter through the same component focus logic, including actual
button activation rather than relying on synthetic browser default actions.
The caller handles navigation outside the active player. Bacchetta's Controls
button emits bar with value 1 (reveal and enter focus), never a visibility toggle;
0 remains explicit hide. `back()` dismisses a player menu or focused controls
and returns true when handled, so the app can navigate only after that boundary.

## Shared control geometry (0.23.2)

Filo, bacchetta and proscenio read `--z-control-hit` (44px by default). v2's
shared token source supplies it; v1 components use the same fallback without
requiring a v2 stylesheet. Menus and header search no longer use smaller hit
areas. Where v2 tokens are present, menu/key spacing uses their spacing scale.

Focus is an outline, not the selected value's accent/marker. TV remote input
explicitly shows the focused control even after pointer use; using the pointer
removes that TV-focus mode again. Screen/subtitle pickers use the focus colour,
while the current header destination is underlined as well as accented.

## Native captions and custom chrome (0.23.4)

Auto-positioned horizontal cues move above the custom control chrome while it
actually overlaps the video. This changes native VTTCue layout, not caption
text, cue timing or the renderer. Hiding chrome restores the original auto
position. Explicit cue lines, vertical cues and regions are left alone. Leaving
video for background audio, changing track mode or detaching restores changes.
Native iOS fullscreen is excluded from custom-chrome clearance because its
controls belong to AVPlayer, not filo. Local Chromium sidecar pixels verify
clearance; native iOS/HLS behavior still needs observation on that client.

## Subtitle failure visibility (0.23.5)

Selected does not mean loaded. The settings summary marks loading, unavailable
or audio-only state. A load error has a visible notice independent of the
screen-reader status region; choosing Off clears it. A fully parsed empty flat
VTT is an error, not ready. Selecting the same failed sidecar again retries on
that explicit user action, never in a background retry loop. Native HLS tracks
with no discovered cues remain loading because an early segment may be empty.
This is failure presentation, not a fix for a blocked or obsolete resource URL.

## Native registration and authorized fallback (0.23.7)

Native binding first uses normalized name and language. A unique name may
match an empty native language; a unique offered/native base language may
match a browser label variant. Ambiguous registrations are never guessed.
If the selected offered track has not registered after a single one-second
metadata grace period, filo may add one native HTML track from that same
CURRENT validated same-origin src. No caption text overlay or arbitrary URL
is accepted. Attempt state is bounded to the item/offer and clears on an
explicit engine-mode change or new item; Off, changed selection and detach
cancel a pending attempt. No retry loop is started on failure.

Unknown showing native caption tracks block fallback, with a visible conflict
message, so filo cannot double-render an unmanaged track. When a uniquely
matched native track arrives late, filo removes its fallback and hands the
same selection over. `subtitleTransport` reports native, sidecar or null,
separately from the requested subtitleMode. Local fallback uses real VTT/cue
rendering; simulated track registration is not Safari/AVPlayer proof.

Player-owned key events mark the local DOM event filoOwned; remote keys also
carry filoRemote. App gallery handlers must leave both alone. Root capture
handles the player before gallery bubbling, while normal button Enter retains
its browser default. key() focuses the REAL scrubber before dispatch when
focus is outside. Revealing controls always enters it, even if chrome was
already visible. Application routing remains outside the component.

Bacchetta accepts subtitleState unknown only as unknown, with a disabled
Unknown on screen placeholder, not Off. Current authorized offers plus itemId
may still enable explicit commands; sent commands remain Waiting for screen
until a receiver report. New target/item clears stale selection/offers.
Closing the remote dismisses only; its separate Stop action stops playback.
