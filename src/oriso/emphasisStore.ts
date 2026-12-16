/*
Copyright 2026 Open Resilience Initiative

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** How one form is drawn because of the conversation. */
export interface FormEmphasis {
  /** The form's `scale`: 1 for a listener. */
  scale: number;
  /** How long it takes to get there. */
  durationMs: number;
  /** Growing or settling: the two take different curves. */
  growing: boolean;
}

/**
 * The channel from the layout's emphasis to the forms, without the layout.
 *
 * It rides on the shape store (`OrisoShapeStore.emphasis`), which is the
 * same channel for the same pair — layout to tile — and is already provided
 * for every call, so nothing above the layout had to change for it.
 *
 * The same reason as `OrisoShapeStore`, and a sharper one: speaking changes
 * several times a second, and anything that re-renders the layout bumps the
 * grid's generation, which re-measures every slot and restarts every
 * tile's spring. So the layout publishes here and only the form whose size
 * actually changed renders again (B15).
 */
export class OrisoEmphasisStore {
  private forms = new Map<string, FormEmphasis>();
  private readonly listeners = new Set<() => void>();

  /**
   * Everybody's size, as `scale` and the time to reach it. An entry whose
   * value is unchanged keeps its identity, so its tile does not render.
   */
  public publish(
    next: ReadonlyMap<string, Omit<FormEmphasis, "growing">>,
  ): void {
    let changed = next.size !== this.forms.size;
    const forms = new Map<string, FormEmphasis>();
    for (const [id, { scale, durationMs }] of next) {
      const before = this.forms.get(id);
      if (
        before !== undefined &&
        before.scale === scale &&
        before.durationMs === durationMs
      ) {
        forms.set(id, before);
        continue;
      }
      changed = true;
      forms.set(id, {
        scale,
        durationMs,
        growing: scale > (before?.scale ?? 1),
      });
    }
    if (!changed) return;
    this.forms = forms;
    for (const listener of this.listeners) listener();
  }

  public get(mediaId: string): FormEmphasis | undefined {
    return this.forms.get(mediaId);
  }

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return (): void => void this.listeners.delete(listener);
  };
}
