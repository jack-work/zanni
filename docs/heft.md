# heft

Pick a thing up, throw it about, watch it settle back. Named for lifting
something to judge its weight: an object on the page behaves like one on a
table, moving when pulled and returning when let go.

```html
<nav class="heft-lift"> … <img class="heft" src="portrait.png" alt="…"> … </nav>
```

Everything wearing `.heft` is liftable. No configuration and no init call; a
MutationObserver picks up anything added later. Extracted from figar.org's
`makeDraggable`.

## The two decisions

**It moves the `translate` property, not `transform`.** A filtered or animated
element usually owns its transform already; with `translate` the drag and the
animation stack instead of fighting, and neither knows about the other.

**It raises the ancestor, not the child.** A filter or a transform makes a
stacking context, and no z-index on a child escapes its parent's. The author
marks whatever the element must rise above (a navbar, a card) with
`.heft-lift`, and `body.hefting .heft-lift` lifts it while a drag is live.
figar.org lost an afternoon to this with a portrait inside a navbar.

## When a press becomes a drag

A press commits to nothing. The drag starts on the first move past 8px, and
only if no text selection has begun, so a pull from the margin throws the
object and a pull across words selects them. `preventDefault` waits until the
drag is real, which keeps the element readable and clickable. The native image
drag, its ghost and the selection halo are refused (`user-drag: none`,
`dragstart` cancelled). The pointer is released on `pointerup`,
`pointercancel` and window blur.

## While held, and after

`.held` drops the element's filter (its ongoing raster cost is the seed
animation, see [motion](motion.md)) and pauses any idle animation: a thing in
hand should not also bob on its own. On release `.settling` springs it home
on an overshoot curve, so it arrives like something with mass;
`--heft-settle` (650ms) and `--heft-ease` tune it. The class comes off after
720ms, longer than the spring, so a fresh grab is never animated.

Reduced motion keeps the drag, which answers the pointer directly, and
flattens only the spring.
