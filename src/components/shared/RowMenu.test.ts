import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/svelte';
import '@testing-library/jest-dom/vitest';
import RowMenu from './RowMenu.svelte';

const LABEL = 'More options for Hydro';
const BUTTON_SIZE = 28;

/** The page area without its scrollbars, which is what a fixed position counts from */
function setPageArea(width: number, height: number) {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: width,
  });
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: height,
  });
}

/** Renders the menu with its button at a place on the page that the test can move */
function renderMenu(top = 300, right = 1208) {
  render(RowMenu, { props: { label: LABEL } });
  const button = screen.getByRole('button', { name: LABEL });
  const where = { top, right };
  vi.spyOn(button, 'getBoundingClientRect').mockImplementation(() => ({
    top: where.top,
    bottom: where.top + BUTTON_SIZE,
    left: where.right - BUTTON_SIZE,
    right: where.right,
    width: BUTTON_SIZE,
    height: BUTTON_SIZE,
    x: where.right - BUTTON_SIZE,
    y: where.top,
    toJSON: () => ({}),
  }));
  return { button, where };
}

describe('RowMenu', () => {
  afterEach(() => {
    Reflect.deleteProperty(document.documentElement, 'clientWidth');
    Reflect.deleteProperty(document.documentElement, 'clientHeight');
    vi.restoreAllMocks();
  });

  it('opens on a click and closes on the next', async () => {
    const { button } = renderMenu();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await fireEvent.click(button);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'true');

    await fireEvent.click(button);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on a click anywhere else, and when an entry is chosen', async () => {
    const { button } = renderMenu();

    await fireEvent.click(button);
    await fireEvent.click(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    await fireEvent.click(button);
    await fireEvent.click(screen.getByRole('menu'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('closes on Escape and hands the keyboard back to its button', async () => {
    const { button } = renderMenu();

    await fireEvent.click(button);
    await fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  // Clicking a row that had just been scrolled into view opened the menu and shut it
  // again: the page reports the end of a scroll a moment later, and any report of a
  // scroll used to close the menu. It took a second click to get it.
  it('stays open when the page reports a scroll that left its button where it was', async () => {
    const { button } = renderMenu();

    await fireEvent.click(button);
    await fireEvent.scroll(document.body);

    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('closes once its button has scrolled away from it', async () => {
    const { button, where } = renderMenu();

    await fireEvent.click(button);
    where.top -= 120;
    await fireEvent.scroll(document.body);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('judges a later opening by where its button is then', async () => {
    const { button, where } = renderMenu();

    await fireEvent.click(button);
    await fireEvent.click(button);
    where.top -= 120;
    await fireEvent.click(button);
    await fireEvent.scroll(document.body);

    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('sits under its button with the right edges in line, scrollbar or not', async () => {
    // A 1280-wide window showing a 15-wide scrollbar: the page area is 1265 wide
    setPageArea(1265, 800);
    const { button } = renderMenu(300, 1208);

    await fireEvent.click(button);

    // 1265 - 1208 from the right edge puts the menu's edge on the button's; below
    // the button (300 + 28) with a gap of 4
    await waitFor(() =>
      expect(screen.getByRole('menu')).toHaveAttribute('style', 'top: 332px; right: 57px;')
    );
  });

  it('opens upwards when there is no room below', async () => {
    setPageArea(1265, 800);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(96);
    const { button } = renderMenu(760, 1208);

    await fireEvent.click(button);

    // Its bottom edge sits a gap of 4 above the button's top (800 - 760 + 4)
    await waitFor(() =>
      expect(screen.getByRole('menu')).toHaveAttribute('style', 'bottom: 44px; right: 57px;')
    );
  });

  it('cannot be opened while it is disabled', async () => {
    render(RowMenu, { props: { label: LABEL, disabled: true } });

    expect(screen.getByRole('button', { name: LABEL })).toBeDisabled();
  });
});
