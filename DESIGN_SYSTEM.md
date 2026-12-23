# 🎨 Finance Hub Design System - Complete Reference

## Design System Overview

This document serves as the complete design reference for the Finance Hub redesign.

---

## 1. COLOR SYSTEM

### Primary Colors

```
Primary Blue
  HEX: #3B82F6
  RGB: 59, 130, 246
  Usage: Primary CTAs, links, main actions
  Hover: #2563EB (#0040 darker)
  Active: #1D4ED8 (#0080 darker)
  Disabled: #93C5FD (#4060 lighter, 50% opacity)

Secondary Indigo
  HEX: #6366F1
  RGB: 99, 102, 241
  Usage: Secondary actions, accents, highlights
  Hover: #4F46E5
  Active: #4338CA
  Disabled: #C7D2FE

Tertiary Teal (Premium/Growth)
  HEX: #14B8A6
  RGB: 20, 184, 166
  Usage: Growth indicators, premium features
  Hover: #0D9488
  Active: #0F766E
```

### Semantic Colors

```
Success (Gains, Positive)
  HEX: #10B981
  RGB: 16, 185, 129
  Usage: Positive metrics, gains, growth
  Light: #D1FAE5
  Dark: #047857

Warning (Attention, Caution)
  HEX: #F59E0B
  RGB: 245, 158, 11
  Usage: Alerts, needs attention
  Light: #FEF3C7
  Dark: #D97706

Danger (Losses, Errors)
  HEX: #EF4444
  RGB: 239, 68, 68
  Usage: Errors, losses, deletions
  Light: #FEE2E2
  Dark: #DC2626

Info (Informational)
  HEX: #3B82F6
  RGB: 59, 130, 246
  Usage: Informational messages
  Light: #DBEAFE
  Dark: #1E40AF
```

### Neutral Colors

```
Slate-50   #F8FAFC  (Lightest backgrounds)
Slate-100  #F1F5F9  (Light backgrounds)
Slate-200  #E2E8F0  (Light borders)
Slate-300  #CBD5E1  (Subtle borders)
Slate-400  #94A3B8  (Secondary text)
Slate-500  #64748B  (Tertiary text)
Slate-600  #475569  (Secondary headings)
Slate-700  #334155  (Primary text, slightly muted)
Slate-800  #1E293B  (Primary text)
Slate-900  #0F172A  (Dark backgrounds)
```

### Dark Mode Palette

```
Background Primary:   #0F172A (Slate-900)
Background Secondary: #1E293B (Slate-800)
Background Tertiary:  #334155 (Slate-700)
Text Primary:         #F1F5F9 (Slate-100)
Text Secondary:       #CBD5E1 (Slate-300)
Text Tertiary:        #94A3B8 (Slate-400)
Border:               #334155 (Slate-700)

Card Background:      #1E293B with #334155 border
Hover State:          #334155
Focus State:          #64748B outline
Disabled:             #475569 (muted text)
```

---

## 2. TYPOGRAPHY SYSTEM

### Font Stack

```
Heading Font:  'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif
Body Font:     'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif
Monospace:     'JetBrains Mono', 'SF Mono', Monaco, monospace
```

### Font Sizes & Weights

```
Display 1 (H1)
  Size: 2.5rem (40px)
  Weight: 700 (Bold)
  Line Height: 1.1 (44px)
  Usage: Page titles
  Example: "Welcome back", "Your financial overview"

Display 2 (H2)
  Size: 2rem (32px)
  Weight: 700 (Bold)
  Line Height: 1.1 (35px)
  Usage: Section headings
  Example: "Your net worth", "Goals in focus"

Heading 1 (H3)
  Size: 1.5rem (24px)
  Weight: 600 (Semibold)
  Line Height: 1.25 (30px)
  Usage: Card titles, subsections
  Example: "Monthly snapshot", "Recent activity"

Heading 2 (H4)
  Size: 1.25rem (20px)
  Weight: 600 (Semibold)
  Line Height: 1.4 (28px)
  Usage: Modal headings, list items
  Example: "Add new transaction"

Body Large
  Size: 1.125rem (18px)
  Weight: 400 (Regular)
  Line Height: 1.5 (27px)
  Usage: Intro text, descriptions
  Example: Paragraph introductions

Body (Base)
  Size: 1rem (16px)
  Weight: 400 (Regular)
  Line Height: 1.5 (24px)
  Usage: Primary body text
  Example: Most paragraph text

Body Small
  Size: 0.875rem (14px)
  Weight: 400 (Regular)
  Line Height: 1.5 (21px)
  Usage: Secondary text, labels
  Example: Form labels, captions

Caption
  Size: 0.75rem (12px)
  Weight: 400 (Regular)
  Line Height: 1.5 (18px)
  Usage: Tiny text, footnotes
  Example: Timestamps, hints

Monospace (Amounts)
  Size: 1rem (16px)
  Weight: 600 (Semibold)
  Line Height: 1.5
  Usage: Currency amounts
  Example: "₹1,25,350"
```

### Font Weights

```
Thin:       100 (Rarely used)
Extralight: 200 (Rarely used)
Light:      300 (Minimal use)
Regular:    400 (Body text, default)
Medium:     500 (Form labels, secondary buttons)
Semibold:   600 (Headings, strong text)
Bold:       700 (Primary headings, strong CTAs)
Extrabold:  800 (Rarely used)
Black:      900 (Rarely used)
```

### Letter Spacing

```
Tight:   -0.02em (Headings, dense text)
Normal:  0em (Default)
Wide:    0.02em (Labels, all caps)
Wider:   0.05em (Small caps)
```

---

## 3. SPACING SYSTEM

### Spacing Scale

```
Spacing Scale (4px base):
  2px   (xs)
  4px   (xs)
  8px   (sm)
  12px  (md)
  16px  (lg)
  24px  (xl)
  32px  (2xl)
  48px  (3xl)
  64px  (4xl)
  80px  (5xl)
  96px  (6xl)
```

### Component Spacing

```
Component Padding:
  Button:        12px 24px (vertical horizontal)
  Card:          24px
  Form Input:    12px 16px
  List Item:     12px 16px
  Modal Header:  24px
  Modal Body:    24px
  Modal Footer:  16px 24px

Component Margins:
  Heading:       0 0 16px 0 (bottom margin only)
  Paragraph:     0 0 12px 0
  Card:          0 0 24px 0
  Section:       0 0 48px 0
```

### Gap (Flexbox/Grid)

```
Row Gap:
  Compact:   8px (table rows)
  Normal:    16px (form fields)
  Relaxed:   24px (sections)
  Loose:     32px (major sections)

Column Gap:
  Compact:   8px (table columns)
  Normal:    16px (card columns)
  Relaxed:   24px (layout columns)
  Loose:     32px (major layout)
```

---

## 4. COMPONENT TOKENS

### Shadows

```
Subtle (Cards, light hover)
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);

Small (Button hover, light elevation)
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);

Medium (Cards, standard elevation)
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);

Large (Modals, dropdowns)
  box-shadow: 0 10px 15px rgba(0, 0, 0, 0.1);

XLarge (Tooltips, highest elevation)
  box-shadow: 0 20px 25px rgba(0, 0, 0, 0.1);

Inset (Pressed state)
  box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.05);

None (Flat design)
  box-shadow: none;
```

### Border Radius

```
None:      0px (Rectangular)
Small:     4px (Slight rounding)
Medium:    8px (Standard cards, buttons)
Large:     12px (Large modals, containers)
Full:      9999px (Pill buttons, avatars)

Usage:
  Button:        8px
  Card:          8px
  Input:         8px
  Modal:         12px
  Avatar:        50% (full circle)
  Pill Badge:    9999px
  Tooltip:       4px
```

### Border Width

```
Thin:      1px (Default, most borders)
Medium:    2px (Focus states, strong borders)
Thick:     3px (Emphasis, strong CTAs)
Extra:     4px (Very rare emphasis)
```

### Transitions

```
Fast
  Duration:  150ms
  Easing:    cubic-bezier(0.4, 0, 0.2, 1) (ease-out)
  Usage:     Hover effects, quick feedback
  CSS:       transition: all 150ms cubic-bezier(0.4, 0, 0.2, 1);

Normal
  Duration:  250ms
  Easing:    cubic-bezier(0.4, 0, 0.2, 1) (ease-out)
  Usage:     Opens/closes, state changes
  CSS:       transition: all 250ms cubic-bezier(0.4, 0, 0.2, 1);

Slow
  Duration:  350ms
  Easing:    cubic-bezier(0.4, 0, 0.2, 1) (ease-out)
  Usage:     Animated counters, page transitions
  CSS:       transition: all 350ms cubic-bezier(0.4, 0, 0.2, 1);

Smooth
  Duration:  500ms
  Easing:    cubic-bezier(0.4, 0, 0.2, 1)
  Usage:     Scroll animations, long transitions
  CSS:       transition: all 500ms cubic-bezier(0.4, 0, 0.2, 1);
```

### Z-Index Scale

```
Dropdown:      100  (Dropdowns, hover states)
Sticky:        50   (Sticky headers)
Modal:         200  (Modal backgrounds)
Modal Content: 210  (Modal foreground)
Tooltip:       300  (Tooltips, top-most)
Notification:  350  (Toast notifications, highest)
```

---

## 5. BREAKPOINTS

```
Mobile First Approach:

Extra Small (xs)
  Screen:  360px - 639px
  Usage:   Mobile phones
  Example: iPhone SE

Small (sm)
  Screen:  640px - 767px
  Usage:   Tablets (portrait)
  Example: iPad

Medium (md)
  Screen:  768px - 1023px
  Usage:   Tablets (landscape)
  Example: iPad Pro

Large (lg)
  Screen:  1024px - 1279px
  Usage:   Laptops
  Example: MacBook Air

Extra Large (xl)
  Screen:  1280px - 1535px
  Usage:   Desktops
  Example: iMac

2XL (2xl)
  Screen:  1536px+
  Usage:   Large monitors
  Example: Ultra-wide monitor
```

### Media Query Examples

```css
/* Mobile First */
@media (min-width: 640px) { /* sm */ }
@media (min-width: 768px) { /* md */ }
@media (min-width: 1024px) { /* lg */ }
@media (min-width: 1280px) { /* xl */ }
@media (min-width: 1536px) { /* 2xl */ }

/* Dark Mode */
@media (prefers-color-scheme: dark) { }

/* Reduced Motion */
@media (prefers-reduced-motion: reduce) { }

/* High Contrast */
@media (prefers-contrast: more) { }
```

---

## 6. BUTTON VARIANTS

### Primary Button
```
Background:    #3B82F6 (Blue)
Text Color:    #FFFFFF (White)
Border:        None
Padding:       12px 24px
Border Radius: 8px
Font Weight:   600 (Semibold)
Cursor:        pointer
Shadow:        0 1px 2px rgba(0, 0, 0, 0.05)

States:
  Hover:       Background #2563EB (darker blue)
  Active:      Background #1D4ED8 (even darker)
  Focus:       Outline 2px offset 2px #3B82F6
  Disabled:    Background #93C5FD (lighter), opacity 50%, cursor not-allowed
```

### Secondary Button
```
Background:    #E0E7FF (Light indigo)
Text Color:    #4F46E5 (Indigo)
Border:        1px #C7D2FE
Padding:       12px 24px
Border Radius: 8px
Font Weight:   600
Cursor:        pointer
Shadow:        0 1px 2px rgba(0, 0, 0, 0.05)

States:
  Hover:       Background #C7D2FE
  Active:      Background #A5B4FC
  Focus:       Outline 2px offset 2px #6366F1
  Disabled:    Background #F3F4F6, text #D1D5DB
```

### Tertiary (Text) Button
```
Background:    Transparent
Text Color:    #3B82F6 (Blue)
Border:        None
Padding:       12px 24px
Underline:     Hover underline
Cursor:        pointer

States:
  Hover:       Background #DBEAFE (light blue)
  Active:      Background #BFDBFE
  Focus:       Outline 2px offset 2px #3B82F6
  Disabled:    Text #D1D5DB, cursor not-allowed
```

### Danger Button
```
Background:    #EF4444 (Red)
Text Color:    #FFFFFF
Border:        None
Padding:       12px 24px
Cursor:        pointer

States:
  Hover:       Background #DC2626
  Active:      Background #991B1B
  Focus:       Outline 2px offset 2px #EF4444
  Disabled:    Background #FECACA
```

---

## 7. FORM ELEMENTS

### Input Field
```
Background:    #FFFFFF (White)
Border:        1px #E2E8F0 (Slate-200)
Border Radius: 8px
Padding:       12px 16px
Font Size:     16px (1rem, prevents zoom on iOS)
Font Family:   Inter, sans-serif

States:
  Hover:       Border #CBD5E1 (Slate-300)
  Focus:       Border #3B82F6, outline #3B82F6 2px
  Filled:      Border #3B82F6
  Error:       Border #EF4444, background #FEE2E2
  Disabled:    Background #F3F4F6, text #D1D5DB
  
Placeholder:   Color #94A3B8 (Slate-400)
Label:         Size 14px, weight 500, color #1E293B
Helper Text:   Size 12px, color #64748B
Error Text:    Size 12px, color #EF4444
```

### Checkbox & Radio
```
Size:          20px (touch target 44x44px with padding)
Border:        2px
Border Color:  #CBD5E1 (Slate-300)
Border Radius: 4px (checkbox), 50% (radio)
Checked Color: #3B82F6
Checked Icon:  White checkmark/dot

States:
  Hover:       Border #3B82F6
  Focus:       Outline 2px offset 2px #3B82F6
  Disabled:    Background #F3F4F6, opacity 50%
```

### Select Dropdown
```
Similar to input field
Padding Right:   40px (for arrow)
Arrow Icon:      #64748B
Font Size:       16px (1rem)

States:
  Open:          Border #3B82F6, arrow rotated 180°
  Hover:         Border #CBD5E1
  Focus:         Border #3B82F6, outline
  Disabled:      Background #F3F4F6
```

---

## 8. CARD VARIANTS

### Standard Card
```
Background:    #FFFFFF (White)
Border:        1px #E2E8F0
Border Radius: 8px
Padding:       24px
Shadow:        0 1px 3px rgba(0, 0, 0, 0.1)
Transition:    all 150ms ease-out

Hover:         Shadow 0 4px 6px, border #CBD5E1
Interactions:  Click to expand/details
```

### Elevated Card
```
Background:    #FFFFFF
Border:        None
Border Radius: 8px
Padding:       24px
Shadow:        0 4px 6px rgba(0, 0, 0, 0.1)

Hover:         Shadow 0 10px 15px
Interactions:  Primary call-to-action
```

### Bordered Card (Outline)
```
Background:    #F8FAFC
Border:        2px #E2E8F0
Border Radius: 8px
Padding:       20px
Shadow:        None

Hover:         Border #3B82F6
Interactions:  Secondary actions
```

---

## 9. ICON SYSTEM

### Icon Sizing

```
Tiny:    16px   (12px)
Small:   20px   (16px)
Base:    24px   (default)
Medium:  32px   (28px)
Large:   48px   (40px)
XLarge:  64px   (56px)
```

### Icon Colors

```
Default:    #64748B (Slate-500)
Primary:    #3B82F6 (Blue, links)
Success:    #10B981 (Green, positive)
Warning:    #F59E0B (Amber, attention)
Danger:     #EF4444 (Red, errors)
Muted:      #94A3B8 (Slate-400, disabled)
```

### Icon Styling

```
Stroke Width:  1.5px - 2px (for thin icons)
Viewbox:       0 0 24 24 (standard size)
Fill:          currentColor (inherits color)
```

---

## 10. STATUS & STATE INDICATORS

### Status Badge Colors

```
Active:      Green (#10B981) on Light (#D1FAE5)
Inactive:    Gray (#64748B) on Light (#F3F4F6)
Pending:     Amber (#F59E0B) on Light (#FEF3C7)
Error:       Red (#EF4444) on Light (#FEE2E2)
Success:     Green (#10B981) on Light (#D1FAE5)
Warning:     Amber (#F59E0B) on Light (#FEF3C7)
Info:        Blue (#3B82F6) on Light (#DBEAFE)
```

### Progress Indicators

```
Full:        #10B981 (Green)
Most:        #84CC16 (Lime)
Half:        #F59E0B (Amber)
Low:         #EF4444 (Red)
```

---

## 11. GRADIENTS

### Primary Gradient (Backgrounds)
```
From:        #3B82F6 (Blue)
To:          #6366F1 (Indigo)
Direction:   135deg (top-left to bottom-right)
Opacity:     10% - 20% (subtle)
```

### Success Gradient
```
From:        #10B981 (Green)
To:          #34D399 (Light green)
Direction:   135deg
Opacity:     15%
```

### Warning Gradient
```
From:        #F59E0B (Amber)
To:          #FBBF24 (Light amber)
Direction:   135deg
Opacity:     15%
```

---

## 12. ANIMATIONS & KEYFRAMES

### Fade In
```css
@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}
animation: fadeIn 250ms ease-out;
```

### Slide In (from left)
```css
@keyframes slideInLeft {
  from { transform: translateX(-24px); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
}
animation: slideInLeft 250ms ease-out;
```

### Bounce (count animation)
```css
@keyframes bounce {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}
animation: bounce 1s ease-in-out infinite;
```

### Spin (loading)
```css
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
animation: spin 1s linear infinite;
```

### Pulse (emphasis)
```css
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
```

---

## Implementation Example

```css
:root {
  /* Colors */
  --color-primary: #3B82F6;
  --color-success: #10B981;
  --color-warning: #F59E0B;
  --color-danger: #EF4444;
  --text-primary: #1E293B;
  --bg-primary: #F8FAFC;
  
  /* Typography */
  --font-family: 'Inter', sans-serif;
  --font-size-base: 1rem;
  --font-weight-semibold: 600;
  
  /* Spacing */
  --spacing-unit: 0.25rem;
  --spacing-md: 1rem;
  --spacing-lg: 1.5rem;
  
  /* Transitions */
  --transition-normal: 250ms cubic-bezier(0.4, 0, 0.2, 1);
  
  /* Shadows */
  --shadow-md: 0 4px 6px rgba(0, 0, 0, 0.1);
  
  /* Border Radius */
  --radius-md: 0.5rem;
}

@media (prefers-color-scheme: dark) {
  :root {
    --text-primary: #F1F5F9;
    --bg-primary: #0F172A;
  }
}

button {
  background-color: var(--color-primary);
  font-family: var(--font-family);
  padding: calc(var(--spacing-unit) * 3) calc(var(--spacing-unit) * 6);
  border-radius: var(--radius-md);
  transition: var(--transition-normal);
  box-shadow: var(--shadow-md);
}
```

---

## Usage Guidelines

1. **Always use design tokens** - Don't hardcode values
2. **Maintain consistency** - Use the system, don't deviate
3. **Test contrast** - Ensure WCAG AA compliance
4. **Respect spacing** - Don't create custom gaps
5. **Use semantics** - Apply colors by meaning, not appearance
6. **Animate purposefully** - Only for feedback, not distraction
7. **Test accessibility** - Every component should be inclusive
8. **Document changes** - Update this guide if adding new tokens

---

**This design system is living and evolving. Update it as the product grows!**
