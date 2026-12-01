# Design system

- **Palette:** monochrome zinc scale (black/white), hairline borders instead of shadows. Colour only for state:
  awaiting (amber), verified (green), failed (red), stop (red). Dark, light and high-contrast themes.
- **Type:** Segoe UI Variable (Display/Text) with Nirmala UI fallback for Indian scripts; tight negative tracking
  on headings.
- **Components:** shadcn-style primitives on Radix (Button, Card, Input/Field, Switch, Slider, Segmented, StatusPill),
  voice orb, companion pill (Dynamic-Island style), floating pill navigation.
- **Motion:** press scale 0.97 @160 ms, entrances from 0.96 + fade with `cubic-bezier(0.23,1,0.32,1)`, linear
  spin only for constant motion, `prefers-reduced-motion` respected.
- **Accessibility:** every control labelled; live regions for status and confirmations; earcons for state;
  keyboard: Esc = stop, Ctrl+Shift+Space = talk/stop.
- **Status:** functional design in place; a visual polish pass is planned after testing.
