import { describe, expect, it, vi } from 'vitest';

import { runStep, runSteps } from './steps.ts';

import type { TStep } from '../types.ts';
import type { Page } from 'playwright';

const BASE_URL = 'http://127.0.0.1:1234';

/** A hand-written fake `Page` that just records the calls made against it. */
const fakePage = () => ({
  goto: vi.fn().mockResolvedValue(undefined),
  click: vi.fn().mockResolvedValue(undefined),
  fill: vi.fn().mockResolvedValue(undefined),
  selectOption: vi.fn().mockResolvedValue(undefined),
  waitForSelector: vi.fn().mockResolvedValue(undefined),
  waitForLoadState: vi.fn().mockResolvedValue(undefined),
});

describe('runStep — goto', () => {
  it.each([
    ['#/settings', `${BASE_URL}/#/settings`],
    ['/settings', `${BASE_URL}/settings`],
    ['settings', `${BASE_URL}/settings`],
    ['http://example.com/foo', 'http://example.com/foo'],
  ])('resolves %s against baseUrl to %s', async (url, expected) => {
    const page = fakePage();

    await runStep(page as unknown as Page, { action: 'goto', url }, BASE_URL);

    expect(page.goto).toHaveBeenCalledExactlyOnceWith(expected);
  });
});

describe('runStep — other actions', () => {
  it('maps click to page.click(selector)', async () => {
    const page = fakePage();

    await runStep(
      page as unknown as Page,
      { action: 'click', selector: '[data-testid="x"]' },
      BASE_URL
    );

    expect(page.click).toHaveBeenCalledExactlyOnceWith('[data-testid="x"]');
  });

  it('maps fill to page.fill(selector, value)', async () => {
    const page = fakePage();

    await runStep(
      page as unknown as Page,
      { action: 'fill', selector: '#search', value: 'hello' },
      BASE_URL
    );

    expect(page.fill).toHaveBeenCalledExactlyOnceWith('#search', 'hello');
  });

  it('maps select to page.selectOption(selector, value)', async () => {
    const page = fakePage();

    await runStep(
      page as unknown as Page,
      { action: 'select', selector: '#theme', value: 'dark' },
      BASE_URL
    );

    expect(page.selectOption).toHaveBeenCalledExactlyOnceWith('#theme', 'dark');
  });

  it('maps wait with a selector to page.waitForSelector(selector)', async () => {
    const page = fakePage();

    await runStep(page as unknown as Page, { action: 'wait', selector: '#ready' }, BASE_URL);

    expect(page.waitForSelector).toHaveBeenCalledExactlyOnceWith('#ready');
    expect(page.waitForLoadState).not.toHaveBeenCalled();
  });

  it('maps wait without a selector to page.waitForLoadState()', async () => {
    const page = fakePage();

    await runStep(page as unknown as Page, { action: 'wait' }, BASE_URL);

    expect(page.waitForLoadState).toHaveBeenCalledExactlyOnceWith();
    expect(page.waitForSelector).not.toHaveBeenCalled();
  });

  it('throws naming the action for an unknown step shape', async () => {
    const page = fakePage();
    const bogus = { action: 'scroll' } as unknown as TStep;

    await expect(runStep(page as unknown as Page, bogus, BASE_URL)).rejects.toThrow(/scroll/);
  });
});

describe('runSteps', () => {
  it('runs steps in order', async () => {
    const page = fakePage();
    const calls: string[] = [];

    page.click.mockImplementation((selector: string) => {
      calls.push(`click:${selector}`);

      return Promise.resolve();
    });
    page.fill.mockImplementation((selector: string, value: string) => {
      calls.push(`fill:${selector}:${value}`);

      return Promise.resolve();
    });

    const steps: TStep[] = [
      { action: 'click', selector: '#a' },
      { action: 'fill', selector: '#b', value: 'v' },
    ];

    await runSteps(page as unknown as Page, steps, BASE_URL);

    expect(calls).toStrictEqual(['click:#a', 'fill:#b:v']);
  });

  it('stops at the first failure, leaving later steps uncalled', async () => {
    const page = fakePage();

    page.click.mockRejectedValue(new Error('selector not found'));

    const steps: TStep[] = [
      { action: 'click', selector: '#broken' },
      { action: 'fill', selector: '#b', value: 'v' },
    ];

    await expect(runSteps(page as unknown as Page, steps, BASE_URL)).rejects.toThrow(
      'selector not found'
    );

    expect(page.fill).not.toHaveBeenCalled();
  });
});
