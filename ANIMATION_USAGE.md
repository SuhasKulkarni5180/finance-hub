# Phase 4: Animation System - Usage Guide

## Overview

The Finance Hub now includes a comprehensive animation system that provides smooth transitions, micro-interactions, and polished UX without sacrificing performance or accessibility.

## Animation Classes

### Entry Animations

Add any of these animations to elements for entrance effects:

```css
/* Fade in - simple opacity transition */
.fadeIn { animation: fadeIn 300ms ease-out; }

/* Fade in with upward slide */
.fadeInSlideUp { animation: fadeInSlideUp 300ms ease-out; }

/* Fade in with downward slide */
.fadeInSlideDown { animation: fadeInSlideDown 300ms ease-out; }

/* Cascade effect - staggered entrance */
.cascadeIn { animation: cascadeIn 600ms ease-out; }

/* Scale in - zoom from small to normal */
.scaleIn { animation: scaleIn 300ms ease-out; }
```

### Interactive Animations

Automatically applied to interactive elements:

```css
.primary-button:hover      /* Lifts up with shadow */
.secondary-button:hover    /* Subtle lift and shadow */
.icon-button:hover         /* Scales and lifts */
.nav-item:hover            /* Slides right slightly */
.form-field input:focus    /* Scales slightly */
```

### Loading States

```html
<!-- Spinner -->
<span class="loading-spinner"></span>
<span class="loading-spinner small"></span>
<span class="loading-spinner large"></span>

<!-- Skeleton Loader -->
<div class="skeleton-loader skeleton-card"></div>
<div class="skeleton-loader skeleton-title"></div>
<div class="skeleton-loader skeleton-text"></div>
```

### Form Validation

```html
<!-- Error state - automatically shakes -->
<input type="email" class="error">
<div class="form-field-error show">Invalid email format</div>

<!-- Success state - shows checkmark -->
<input type="email" class="success">
<div class="form-field-success show">✓ Valid</div>
```

## JavaScript API: AnimationUtils

### Basic Usage

```javascript
import { AnimationUtils } from './app.js';

// Add entrance animation
AnimationUtils.animateEntrance(element, 'fadeIn', 300);

// Control button loading state
const button = document.querySelector('.primary-button');
AnimationUtils.startButtonLoading(button);
setTimeout(() => AnimationUtils.stopButtonLoading(button), 2000);

// Show form validation
const field = document.querySelector('input[type="email"]');
AnimationUtils.showFieldError(field, 'Invalid email format');
// Later...
AnimationUtils.clearFieldError(field);
AnimationUtils.showFieldSuccess(field, 'Valid email');

// Create skeleton loader
AnimationUtils.createSkeleton('.card-container', 3);
// After data loads...
AnimationUtils.replaceSkeleton('.card-container', htmlContent);
```

### Available Methods

#### `animateEntrance(element, type, duration)`
Adds an entrance animation to an element.
- `element`: DOM element to animate
- `type`: Animation name ('fadeIn', 'cascadeIn', etc.)
- `duration`: Duration in ms (default: 300)

#### `startButtonLoading(button)`
Shows a loading spinner in a button.
- Disables the button
- Saves original HTML content
- Displays spinner

#### `stopButtonLoading(button)`
Restores button from loading state.
- Enables the button
- Restores original content

#### `showFieldError(field, message)`
Shows validation error on form field.
- Adds error styling
- Triggers shake animation
- Displays error message

#### `clearFieldError(field)`
Clears validation error styling.

#### `showFieldSuccess(field, message)`
Shows success state on form field.
- Adds success styling
- Displays success message with checkmark

#### `createSkeleton(containerSelector, itemCount)`
Creates skeleton loaders in a container.
- `containerSelector`: CSS selector for container
- `itemCount`: Number of skeleton cards (default: 3)

#### `replaceSkeleton(containerSelector, content)`
Replaces skeletons with actual content.
- Fades in new content
- Removes skeleton elements

#### `scrollToElement(element, smooth)`
Scrolls to an element.
- `smooth`: Use smooth scroll (default: true)

#### `observeScrollAnimations()`
Initializes scroll-triggered animations.
- Watches for elements with `[data-animate-scroll]`
- Triggers animation when in viewport

#### `transitionToPage(callback)`
Transitions page content with animation.
- Provides clean fade transition
- Calls callback after animation completes

#### `createRipple(event, elementSelector)`
Creates ripple effect on button click.
- Used internally for button click feedback
- Can be used for custom ripple effects

## CSS Animation Variables

Use these variables for consistent timing:

```css
var(--transition-fast)   /* 150ms - button/icon interactions */
var(--transition-normal) /* 250ms - form/dialog animations */
var(--transition-slow)   /* 350ms - card/page transitions */
```

## Common Patterns

### Animated Button with Loading

```html
<button class="primary-button" onclick="submitForm(this)">
  Save Changes
</button>

<script>
async function submitForm(button) {
  AnimationUtils.startButtonLoading(button);
  try {
    await fetch('/api/save', { method: 'POST' });
    AnimationUtils.stopButtonLoading(button);
    AnimationUtils.showFieldSuccess(button, '✓ Saved');
  } catch (error) {
    AnimationUtils.stopButtonLoading(button);
  }
}
</script>
```

### Form with Validation Animations

```html
<div class="form-field">
  <input type="email" id="email" placeholder="Enter email">
  <div class="form-field-error"></div>
  <div class="form-field-success"></div>
</div>

<script>
document.getElementById('email').addEventListener('blur', (e) => {
  const email = e.target.value;
  if (!email.includes('@')) {
    AnimationUtils.showFieldError(e.target, 'Invalid email format');
  } else {
    AnimationUtils.clearFieldError(e.target);
    AnimationUtils.showFieldSuccess(e.target, 'Valid email');
  }
});
</script>
```

### Data Loading with Skeleton

```html
<div class="card-container"></div>

<script>
async function loadCards() {
  AnimationUtils.createSkeleton('.card-container', 3);
  
  const response = await fetch('/api/cards');
  const html = await response.text();
  
  AnimationUtils.replaceSkeleton('.card-container', html);
}
</script>
```

### Scroll-Triggered Animations

```html
<div class="card" data-animate-scroll>
  Card animates in when scrolled into view
</div>

<script>
AnimationUtils.observeScrollAnimations();
</script>
```

## Performance Considerations

1. **GPU Acceleration**: Animations use `transform` and `opacity` only
2. **No Layout Shifts**: Avoids animating width, height, or position
3. **Smooth 60fps**: CSS-based animations optimized for performance
4. **Lazy Animation**: Scroll animations only applied when needed

## Accessibility

All animations respect user preferences:

```css
@media (prefers-reduced-motion: reduce) {
  /* Animations disabled for users who prefer reduced motion */
  animation-duration: 0.01ms !important;
  transition-duration: 0.01ms !important;
}
```

Users can disable animations in their OS settings:
- **macOS**: System Preferences > Accessibility > Display > Reduce motion
- **Windows**: Settings > Ease of Access > Display > Show animations
- **iOS**: Settings > Accessibility > Motion > Reduce Motion
- **Android**: Developer Options > Animation scale

## Dark Mode Support

All animations automatically adapt to dark mode:

```css
body.dark dialog::backdrop {
  background: rgba(15, 23, 42, 0.5);
}

body.dark .skeleton-loader {
  /* Adjusted colors for dark mode */
}
```

## Browser Compatibility

| Feature | Chrome | Firefox | Safari | Edge |
|---------|--------|---------|--------|------|
| CSS Animations | ✓ 90+ | ✓ 88+ | ✓ 14+ | ✓ 90+ |
| CSS Transitions | ✓ 90+ | ✓ 88+ | ✓ 14+ | ✓ 90+ |
| IntersectionObserver | ✓ 51+ | ✓ 55+ | ✓ 12.1+ | ✓ 15+ |
| Backdrop Filter | ✓ 76+ | ✓ 103+ | ✓ 9+ | ✓ 79+ |

## Troubleshooting

### Animations not showing
- Check if element has `prefers-reduced-motion: reduce`
- Verify CSS is loaded (check browser dev tools)
- Ensure element has proper CSS class

### Animations jerky/stuttering
- Check for JavaScript blocking main thread
- Verify GPU acceleration is enabled
- Use Chrome DevTools Performance tab to profile

### Animation too fast/slow
- Adjust duration in CSS or JavaScript
- Use `--transition-*` variables for consistency
- Consider user's device performance

### Conflicts with other animations
- Check CSS specificity
- Use `!important` only as last resort
- Consider animation timing to avoid overlaps

## Best Practices

1. **Keep animations brief** (150-350ms)
2. **Use consistent timing** (use CSS variables)
3. **Respect user preferences** (prefers-reduced-motion)
4. **Avoid animation overload** (too many concurrent animations)
5. **Test on actual devices** (not just desktop browsers)
6. **Monitor performance** (maintain 60fps)
7. **Provide feedback** (users need to know state changes)
8. **Don't animate everything** (subtle is better)

## Examples

### Animated Card Grid

```html
<div class="metrics-row">
  <div class="metric-card" style="animation-delay: 0ms">Card 1</div>
  <div class="metric-card" style="animation-delay: 50ms">Card 2</div>
  <div class="metric-card" style="animation-delay: 100ms">Card 3</div>
</div>
```

### Animated Form Submit

```javascript
document.querySelector('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('.primary-button');
  
  AnimationUtils.startButtonLoading(btn);
  
  try {
    const res = await fetch('/api/submit', { method: 'POST' });
    AnimationUtils.stopButtonLoading(btn);
    showToast('Success!');
  } catch (err) {
    AnimationUtils.stopButtonLoading(btn);
    showToast('Error: ' + err.message);
  }
});
```

---

For more information, see [PHASE4_ANIMATIONS.md](PHASE4_ANIMATIONS.md)
