import { test, expect } from '@playwright/test';
import { GateWatcher, waitForReady, clickFirst } from './harness';

/**
 * Requirements that come from GAME_BRIEF.md rather than from CLAUDE.md's error
 * rules, asserted so they cannot quietly regress.
 *
 * These are cheap to state and easy to lose: a system that is wired but never
 * written to looks identical to one that works, right up until someone reads the
 * ledger and finds it empty. Each test below names the line of the brief it
 * enforces.
 */
test.describe('the brief', () => {
  test('the death sets the starting state of the afterlife', async ({ page }) => {
    const watcher = new GateWatcher(page);
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // GAME_BRIEF.md § Act 1: "Each death sets the starting state of the
    // afterlife: violent, unjust deaths begin with heavy attachment (rage, fear,
    // unfinished business); peaceful deaths begin light."
    const handover = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      await api.goTo('death.heart-attack');
      const before = api.attachment();

      // Run the vignette to its end rather than waiting out three minutes.
      for (let guard = 0; guard < 40; guard += 1) {
        const beat = api.beat();
        if (!beat || beat.id === 'after') {
          break;
        }
        api.advanceBeat();
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }
      // Let the final beat actually run, since the handover happens in update.
      await new Promise<void>((resolve) => {
        let seen = 0;
        const tick = (): void => {
          seen += 1;
          if (seen >= 12) {
            resolve();
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      return { before, after: api.attachment(), will: api.will(), beat: api.beat()?.id };
    });

    expect(
      handover.after,
      `The heart-attack vignette ended on beat "${String(handover.beat)}" without setting the ` +
        'attachment the afterlife starts from. GAME_BRIEF.md § Act 1 requires the death to set it.',
    ).toBeGreaterThan(0);
    expect(
      handover.will,
      'A soul arriving with attachment should arrive with less will to spend.',
    ).toBeLessThan(1);

    await watcher.assertClean('while playing the vignette to its handover');
  });

  test('the life review moves karma, measured as effect on another person', async ({ page }) => {
    const watcher = new GateWatcher(page);
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // GAME_BRIEF.md § Systems: "KARMA: the player's personal ledger, measured by
    // effect on others as felt in the review, not by a good/evil meter."
    const review = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      await api.goTo('light.life-review');
      const before = { karma: api.karma(), harmony: api.harmony(), shards: api.shards().length };

      for (let guard = 0; guard < 40; guard += 1) {
        const beat = api.beat();
        if (!beat || beat.id === 'wait') {
          break;
        }
        api.advanceBeat();
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }
      await new Promise<void>((resolve) => {
        let seen = 0;
        const tick = (): void => {
          seen += 1;
          if (seen >= 12) {
            resolve();
            return;
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

      return { before, karma: api.karma(), harmony: api.harmony(), shards: api.shards().length };
    });

    expect(
      review.karma,
      'The life review is the moral engine and must enter something in the karma ledger.',
    ).not.toBe(review.before.karma);
    expect(
      review.harmony,
      'Harmony rises because the moment was faced rather than passed over.',
    ).toBeGreaterThan(review.before.harmony);
    expect(review.shards, 'The review should leave a memory shard behind.').toBeGreaterThan(
      review.before.shards,
    );

    await watcher.assertClean('while playing the life review');
  });

  test('the spirit body carries the soul’s state once the player is out of the body', async ({ page }) => {
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // GAME_BRIEF.md § Platform and art direction: "The player's spirit body is
    // emissive; its brightness and color reflect karma, so the world shows the
    // soul's state."
    const states = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      const settle = async (): Promise<void> => {
        await new Promise<void>((resolve) => {
          let seen = 0;
          const tick = (): void => {
            seen += 1;
            if (seen >= 6) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      };

      await api.goTo('death.heart-attack');
      await settle();
      const alive = api.discarnate();

      await api.goTo('threshold.tunnel');
      await settle();
      const dead = api.discarnate();
      const neutral = { ...api.spiritBody() };

      // Drive the ledger and read the body again: the appearance has to follow.
      await api.goTo('light.life-review');
      await settle();
      for (let guard = 0; guard < 40; guard += 1) {
        const beat = api.beat();
        if (!beat || beat.id === 'wait') {
          break;
        }
        api.advanceBeat();
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }
      await settle();
      return { alive, dead, neutral, afterReview: { ...api.spiritBody() }, karma: api.karma() };
    });

    expect(states.alive, 'The player is still in their body during the vignette.').toBe(false);
    expect(states.dead, 'The player is out of their body by the tunnel.').toBe(true);
    expect(
      states.karma,
      'This check needs the review to have moved karma; it did not.',
    ).not.toBe(0);
    expect(
      states.afterReview,
      'The spirit body must reflect karma. It read identically before and after the ledger moved, ' +
        'so it is showing nothing about the soul’s state.',
    ).not.toEqual(states.neutral);
  });

  test('the loop closes: a life ends, and something outlives it', async ({ page }) => {
    const watcher = new GateWatcher(page);
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // GAME_BRIEF.md § Systems: "each run is a life. Wisdom and unlocked memories
    // persist across runs; specifics fade." And § The Life Market: the cart's
    // contents become the opening conditions of the next run.
    //
    // This is the mechanic the game is named for. Before the river and rebirth
    // existed, nothing in this game outlived a run, so this test could not have
    // passed on any earlier commit.
    const loop = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      const frame = async (): Promise<void> => {
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      };
      const playOut = async (): Promise<void> => {
        for (let guard = 0; guard < 40; guard += 1) {
          const beat = api.beat();
          if (!beat || beat.id === 'wait') {
            break;
          }
          api.advanceBeat();
          await frame();
        }
        for (let i = 0; i < 8; i += 1) {
          await frame();
        }
      };

      api.forgetAllLives();
      const before = api.incarnation();

      // Earn something worth carrying.
      await api.goTo('light.life-review');
      await playOut();

      // Take a lesson, choosing by what is actually takeable rather than by
      // position — an unaffordable first item would otherwise make this test
      // fail for a reason that has nothing to do with the loop.
      await api.goTo('market.trauma');
      await frame();
      let took = false;
      for (const button of [...document.querySelectorAll('.market__item')]) {
        (button as HTMLButtonElement).click();
        const act = document.querySelector<HTMLButtonElement>('.market__act');
        if (act && !act.disabled && act.textContent === 'Take it') {
          act.click();
          took = true;
          break;
        }
      }

      await api.goTo('light.river-of-forgetting');
      await playOut();
      await api.goTo('light.rebirth');
      await playOut();

      const after = api.incarnation();
      document.querySelector<HTMLButtonElement>('.market__nav .overlay__button')?.click();
      await new Promise<void>((resolve) => {
        setTimeout(() => {
          resolve();
        }, 400);
      });

      return { before, after, took, cartAfter: api.cart().length, shardsAfter: api.shards().length };
    });

    expect(loop.took, 'could not take any lesson from the Trauma aisle').toBe(true);
    expect(
      loop.after.lives,
      'Rebirth did not record that a life had ended, so nothing counts the loop.',
    ).toBeGreaterThan(loop.before.lives);
    expect(
      loop.after.wisdom.length,
      'Nothing survived the river. Wisdom is supposed to persist across runs.',
    ).toBeGreaterThan(0);
    expect(
      loop.after.birthmark,
      'A death wound should carry over as the next body\u2019s birthmark (lore bible L-PAST-02).',
    ).toBeDefined();
    expect(
      loop.cartAfter,
      'The cart should be empty in the next life: the particulars do not come with you.',
    ).toBe(0);
    expect(
      loop.shardsAfter,
      'Memory shards persist across runs, so the next life should start carrying them.',
    ).toBeGreaterThan(0);

    await watcher.assertClean('while closing the loop');
  });
  test('the DMT phantoms deepen: geometry first, then the serpent, then the elf', async ({ page }) => {
    const watcher = new GateWatcher(page);
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // The owner's brief for the DMT thread: phantoms of elves, serpents and
    // geometry woven in "as the experience deepens" (lore `L-DMT-04`). A
    // phantom wired in but never shown looks exactly like one that works, so
    // this asserts the order they arrive in, read from the scenes' own probes:
    // nothing in an ordinary room, geometry before the serpent, the serpent
    // before the elf, and in hyperspace a carry-over from the room that then
    // only thickens.
    const seen = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      const frames = (count: number): Promise<void> =>
        new Promise<void>((resolve) => {
          let left = count;
          const tick = (): void => {
            left -= 1;
            if (left <= 0) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      // Advance until the named beat is current, then let it run a few frames.
      const reach = async (id: string): Promise<Readonly<Record<string, number>>> => {
        for (let guard = 0; guard < 20 && api.beat()?.id !== id; guard += 1) {
          api.advanceBeat();
          await frames(2);
        }
        await frames(8);
        return { ...(api.probe() ?? {}) };
      };

      await api.goTo('death.dmt');
      await frames(6);
      const ordinary = { ...(api.probe() ?? {}) };
      const folding = await reach('folding');
      const gone = await reach('gone');

      await api.goTo('dmt.hyperspace');
      await frames(6);
      const arrival = { ...(api.probe() ?? {}) };
      const attended = await reach('attended');
      const shown = await reach('shown');
      return { ordinary, folding, gone, arrival, attended, shown };
    });

    const at = (probe: Readonly<Record<string, number>>, key: string): number => probe[key] ?? -1;

    for (const key of ['glyphPresence', 'serpentPresence', 'elfPresence']) {
      expect(at(seen.ordinary, key), `${key} in the ordinary room, before anything has started`).toBe(0);
    }
    expect(at(seen.folding, 'glyphPresence'), 'geometry on the wall once the room is folding').toBeGreaterThan(0.3);
    expect(at(seen.folding, 'elfPresence'), 'the elf must not arrive before the room has given way').toBe(0);
    expect(at(seen.gone, 'serpentPresence'), 'the serpent once the room has given way').toBeGreaterThan(0.5);
    expect(at(seen.gone, 'elfPresence'), 'the elf in the doorway at the bottom of the fold').toBeGreaterThan(0.3);

    // Changed from "nothing at the start of hyperspace": the blind critic
    // (round two) saw that as the phantoms dropping out at the one moment they
    // should carry over from the room, so the design now carries a serpent and
    // the first small one through, and the count rises from there.
    expect(at(seen.arrival, 'serpentPresence'), 'a serpent carries over from the room into hyperspace').toBeGreaterThan(0.3);
    expect(at(seen.arrival, 'elves'), 'only the first of the small ones at the start of hyperspace').toBeLessThanOrEqual(2);
    expect(at(seen.attended, 'serpentPresence'), 'serpents once something has noticed you').toBeGreaterThan(0.5);
    expect(at(seen.shown, 'elves'), 'most of the small ones are about by the time it asks').toBeGreaterThanOrEqual(4);
    expect(at(seen.shown, 'elves'), 'hyperspace thickens: more of them than at its start').toBeGreaterThan(at(seen.arrival, 'elves'));
    expect(at(seen.shown, 'elfResolve'), 'at least one of them has become a figure').toBeGreaterThan(0.3);

    await watcher.assertClean('while the DMT phantoms deepened');
  });
  test('the soldier sees the cloud on the horizon, it reaches the ditch, and both men pass over', async ({ page }) => {
    const watcher = new GateWatcher(page);
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // The owner's direction for the soldier's death: a nuclear explosion on
    // the horizon, a cloud that comes toward the ditch, and the men passing
    // over. Read from the scene's own probe, so a cloud that never draws or a
    // surge that never arrives fails here rather than looking fine in a
    // single frame.
    const seen = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      const frames = (count: number): Promise<void> =>
        new Promise<void>((resolve) => {
          let left = count;
          const tick = (): void => {
            left -= 1;
            if (left <= 0) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      const reach = async (id: string): Promise<Readonly<Record<string, number>>> => {
        for (let guard = 0; guard < 24 && api.beat()?.id !== id; guard += 1) {
          api.advanceBeat();
          await frames(2);
        }
        await frames(6);
        return { ...(api.probe() ?? {}) };
      };
      await api.goTo('death.soldier');
      await frames(6);
      const before = { ...(api.probe() ?? {}) };
      const silence = await reach('the-silence');
      // Wall-clock time has to pass for the surge to arrive; the beats only
      // advance the story. Wait it out rather than skip it.
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5500);
      });
      const arrived = { ...(api.probe() ?? {}) };
      const lifting = await reach('above');
      return { before, silence, arrived, lifting };
    });

    const at = (probe: Readonly<Record<string, number>>, key: string): number => probe[key] ?? -1;
    expect(at(seen.before, 'cloudAge'), 'no cloud before the light').toBe(0);
    expect(at(seen.silence, 'cloudAge'), 'the cloud is rising once the light has come').toBeGreaterThan(0);
    // The surge's timing, as a property rather than a moment: at its speed it
    // must reach the ditch at the same four seconds the pressure and the sound
    // land. (An earlier version read the probe "during the silence"; at the
    // gate's ~3fps the frames it waited for carried the cloud's clock past the
    // arrival, so it asserted a moment the renderer had already left.)
    const speed = at(seen.silence, 'surgeRadius') / Math.max(0.001, at(seen.silence, 'cloudAge'));
    expect(at(seen.silence, 'surgeReach') / speed, 'the surge reaches the ditch with the pressure and the sound').toBeCloseTo(4, 0);
    expect(at(seen.arrived, 'surgeRadius'), 'the surge reaches the ditch').toBeGreaterThanOrEqual(at(seen.arrived, 'surgeReach'));
    expect(at(seen.arrived, 'cloudHeight'), 'the cap has climbed well above the horizon').toBeGreaterThan(14);
    expect(at(seen.lifting, 'comradeRise'), 'the other man passes over too').toBeGreaterThan(0.5);

    await watcher.assertClean('while the cloud came and the men passed over');
  });

  test('leaving the body on purpose: the protocol, the roll, five places, and the morning', async ({ page }) => {
    const watcher = new GateWatcher(page);
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // The owner's special vignette. Read from the scenes' probes and the exit
    // registry, so a roll that never rolls, a place that is not offered, or a
    // morning that forgets where he went fails here.
    const seen = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      const frames = (count: number): Promise<void> =>
        new Promise<void>((resolve) => {
          let left = count;
          const tick = (): void => {
            left -= 1;
            if (left <= 0) {
              resolve();
              return;
            }
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      const reach = async (id: string): Promise<Readonly<Record<string, number>>> => {
        for (let guard = 0; guard < 24 && api.beat()?.id !== id; guard += 1) {
          api.advanceBeat();
          await frames(2);
        }
        await frames(6);
        return { ...(api.probe() ?? {}) };
      };
      const click = (label: string): boolean => {
        const button = [...document.querySelectorAll<HTMLButtonElement>('.overlay__button')].find((b) => b.textContent === label);
        button?.click();
        return button !== undefined;
      };

      await api.goTo('obe.protocol');
      await frames(6);
      const pictures = await reach('pictures');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 3000);
      });
      const picturesLater = { ...(api.probe() ?? {}) };
      const vibrations = await reach('vibrations');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 4000);
      });
      const shaking = { ...(api.probe() ?? {}) };
      await reach('the-roll');
      const rolledLeft = click('Roll to the left');
      // The roll takes real seconds on the wall clock.
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5500);
      });
      await frames(4);
      const rolled = { ...(api.probe() ?? {}) };
      const out = api.offeredExits().map((offer) => offer.exitId);

      await api.goTo('obe.outside');
      await frames(6);
      await reach('where');
      await frames(4);
      const places = api.offeredExits().map((offer) => offer.exitId);
      const outside = { ...(api.probe() ?? {}) };

      await api.goTo('obe.halls-of-amenti');
      await frames(6);
      await reach('look');
      await frames(4);
      click('His own record');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 4500);
      });
      await frames(4);
      const halls = { ...(api.probe() ?? {}) };

      await api.goTo('obe.return');
      await frames(6);
      const morning = await reach('kept');
      return { pictures, picturesLater, shaking, vibrations, rolledLeft, rolled, out, places, outside, halls, morning };
    });

    const at = (probe: Readonly<Record<string, number>>, key: string): number => probe[key] ?? -1;
    expect(Math.max(at(seen.pictures, 'pictures'), at(seen.picturesLater, 'pictures')), 'the pictures come behind his eyelids').toBeGreaterThan(0.3);
    expect(Math.max(at(seen.pictures, 'atlas'), at(seen.picturesLater, 'atlas')), 'the pictures are the generated images, not noise').toBe(1);
    expect(Math.max(at(seen.vibrations, 'vibration'), at(seen.shaking, 'vibration')), 'the vibrations build').toBeGreaterThan(0.3);
    expect(at(seen.outside, 'generated'), 'the two of them in the bed are the sculpted mesh').toBe(1);
    expect(at(seen.rolled, 'generated'), 'and the same mesh is the body he lies in').toBe(1);
    expect(seen.rolledLeft, 'the roll is offered as a choice').toBe(true);
    expect(at(seen.rolled, 'rolled'), 'he rolled').toBe(1);
    expect(at(seen.rolled, 'rise'), 'and rose to the ceiling').toBe(1);
    expect(seen.out, 'from the ceiling he can turn and look down').toContain('out');
    for (const place of ['someone', 'world', 'time', 'construct', 'halls']) {
      expect(seen.places, `the view from the ceiling offers "${place}"`).toContain(place);
    }
    expect(at(seen.halls, 'loaded'), 'every record in the Halls loads').toBe(4);
    expect(at(seen.halls, 'open'), 'his own record opens').toBeGreaterThan(0.9);
    expect(at(seen.morning, 'went'), 'the morning knows he went to the Halls').toBe(5);

    await watcher.assertClean('while he left his body and came back');
  });

  test('the people he visits out of the body are sculpted meshes, not primitives', async ({ page }) => {
    const watcher = new GateWatcher(page);
    await page.goto('/');
    await waitForReady(page);
    await clickFirst(page);

    // Each generated mesh falls back to primitives if it fails to load, and a
    // fallback renders without an error, so only the scenes' probes can tell
    // a scene that lost its people from one that has them.
    const seen = await page.evaluate(async () => {
      const api = globalThis.__game;
      if (!api) {
        throw new Error('test API missing');
      }
      const frames = (count: number): Promise<void> =>
        new Promise<void>((resolve) => {
          let left = count;
          const tick = (): void => {
            left -= 1;
            if (left <= 0) {
              resolve();
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      await api.goTo('obe.someone-you-love');
      await frames(6);
      const brother = { ...(api.probe() ?? {}) };
      await api.goTo('obe.another-time');
      await frames(6);
      const giza = { ...(api.probe() ?? {}) };
      await api.goTo('obe.another-world');
      await frames(6);
      const world = { ...(api.probe() ?? {}) };
      return { brother, giza, world };
    });

    expect(seen.brother['sculpted'] ?? -1, 'his brother on the sofa is the sculpted mesh').toBe(1);
    expect(seen.giza['crowd'] ?? -1, 'the hauling crew is the sculpted mesh, every man').toBe(24);
    expect(seen.world['beings'] ?? -1, 'the four on the shore are the sculpted mesh').toBe(4);
    expect(seen.world['backdrop'] ?? -1, 'the other world is the generated picture, not a fallback').toBe(1);
    await watcher.assertClean('while he visited his brother, Giza and the other world');
  });
});
