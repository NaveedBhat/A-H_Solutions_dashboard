import { useLayoutEffect, type RefObject } from 'react';

export function useDropdownPlacement(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  optionCount: number,
  openDownward: boolean,
) {
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!open || !anchor || !menu) return;

    const viewport = window.visualViewport;
    function place(event?: Event) {
      if (!anchor || !menu || (event?.target instanceof Node && menu.contains(event.target))) return;
      const trigger = anchor.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const above = Math.max(0, trigger.top - top - 10);
      const below = Math.max(0, bottom - trigger.bottom - 10);

      menu.style.removeProperty('max-height');
      const preferredHeight = menu.getBoundingClientRect().height;
      const opensAbove = !openDownward && preferredHeight > below && above > below;
      menu.dataset.placement = opensAbove ? 'above' : 'below';
      const firstOption = menu.firstElementChild?.getBoundingClientRect().height ?? 0;
      const minimumHeight = Math.min(preferredHeight, firstOption + 8);
      if (openDownward && !event && below < minimumHeight) {
        // Reveal one row when the trigger is too close to the edge for a usable menu.
        menu.style.maxHeight = minimumHeight + 'px';
        menu.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        const updatedBottom = bottom - anchor.getBoundingClientRect().bottom - 3;
        menu.style.maxHeight = Math.min(preferredHeight, Math.max(0, updatedBottom)) + 'px';
        return;
      }
      menu.style.maxHeight = Math.min(preferredHeight, opensAbove ? above : below) + 'px';
    }

    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    viewport?.addEventListener('resize', place);
    viewport?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      viewport?.removeEventListener('resize', place);
      viewport?.removeEventListener('scroll', place);
    };
  }, [open, anchorRef, menuRef, optionCount, openDownward]);
}
