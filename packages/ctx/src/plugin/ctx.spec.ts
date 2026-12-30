import { describe, expect, it } from 'vitest'

import { Container, createLazySlice, createSlice } from '../context'
import { Clock, createTimer } from '../timer'
import { Ctx } from './ctx'

describe('ctx', () => {
  const container = new Container()
  const clock = new Clock()
  const ctx = new Ctx(container, clock)

  it('slice', () => {
    const sliceType = createSlice(0, 'counter')

    expect(ctx.isInjected(sliceType)).toBeFalsy()
    ctx.inject(sliceType)
    expect(ctx.isInjected(sliceType)).toBeTruthy()
    expect(ctx.get(sliceType)).toBe(0)

    ctx.update(sliceType, (x) => x + 1)
    expect(ctx.get(sliceType)).toBe(1)

    ctx.update<number, 'counter'>('counter', (x) => x + 1)
    expect(ctx.get(sliceType)).toBe(2)

    ctx.set(sliceType, 100)
    expect(ctx.get(sliceType)).toBe(100)

    ctx.set<number, 'counter'>(sliceType, 200)
    expect(ctx.get(sliceType)).toBe(200)

    ctx.remove(sliceType)
    expect(ctx.isInjected(sliceType)).toBeFalsy()
    expect(() => ctx.get(sliceType)).toThrow()
  })

  it('timer', async () => {
    const timerType = createTimer('timer')

    expect(ctx.isRecorded(timerType)).toBeFalsy()
    ctx.record(timerType)
    expect(ctx.isRecorded(timerType)).toBeTruthy()

    setTimeout(() => {
      ctx.done(timerType)
    }, 10)

    await expect(ctx.wait(timerType)).resolves.toBeUndefined()
  })

  it('produce', () => {
    const same = ctx.produce()
    expect(same).toBe(ctx)

    const different = ctx.produce({ displayName: 'test', package: 'test' })
    expect(different).not.toBe(ctx)
    expect(different.meta).toEqual({ displayName: 'test', package: 'test' })

    const sliceType = createSlice('Foo', 'message')
    different.inject(sliceType)

    // The two share one container.
    expect(same.get(sliceType)).toBe('Foo')
  })

  it('tells an observer what is done with the ctx', async () => {
    const events: string[] = []
    const observed = ctx.produce(undefined, undefined, (type, name) => {
      events.push(`${type} ${name}`)
    })
    expect(observed).not.toBe(ctx)

    const sliceType = createSlice('Foo', 'observed')
    const done = createTimer('done')
    const late = createTimer('late', 10)
    observed.inject(sliceType).record(done).record(late)
    observed.get(sliceType)
    observed.set('observed', 'Bar')

    const waiting = observed.wait(done)
    const failing = observed.wait(late)
    // A wait is told when it starts.
    expect(events).toContain('wait done')
    expect(events).not.toContain('waited done')

    observed.done(done)
    await waiting
    await expect(failing).rejects.toMatchObject({ code: 'timerTimeout' })
    observed.remove(sliceType).clearTimer(done)

    expect(events).toEqual([
      'inject observed',
      'record done',
      'record late',
      'use observed',
      'use observed',
      'wait done',
      'wait late',
      'done done',
      'waited done',
      'timeout late',
      'remove observed',
      'clear done',
    ])
  })

  it('takes null as the value of a lazy slice', () => {
    const local = new Ctx(new Container(), new Clock())
    const lazy = createLazySlice<number | null, 'nullable'>('nullable')
    const unset = createLazySlice<number | null, 'unset'>('unset')
    const eager = createSlice<number | null>(1, 'eager')

    local.inject(lazy, null).inject(unset).inject(eager, null)
    expect(local.get(lazy)).toBeNull()
    expect(() => local.get(unset)).toThrow('has no value yet')
    // A slice with a default value keeps it.
    expect(local.get(eager)).toBe(1)
  })

  it('throws when a slice of the same type is injected again', () => {
    const sliceType = createSlice(0, 'twice')
    const local = new Ctx(new Container(), new Clock())
    local.inject(sliceType, 1)

    expect(() => local.inject(sliceType, 2)).toThrow(
      'Slice "twice" is already in the ctx.'
    )
    expect(local.get(sliceType)).toBe(1)

    local.remove(sliceType).inject(sliceType, 2)
    expect(local.get(sliceType)).toBe(2)
  })

  it('gives the slices and the timers to the owner of the call', () => {
    const container = new Container()
    const clock = new Clock()
    const local = new Ctx(container, clock)
    const a = createSlice(0, 'a')
    const b = createSlice(0, 'b')
    const free = createSlice(0, 'free')
    const TimerA = createTimer('TimerA')
    const TimerFree = createTimer('TimerFree')
    const outer = {}
    const inner = {}

    container.own(outer, () =>
      clock.own(outer, () => {
        // The calls can nest. The owner of the inner call counts in it.
        container.own(inner, () => local.inject(b))
        local.inject(a).record(TimerA)
      })
    )
    local.inject(free).record(TimerFree)

    container.release(new Set([outer]))
    clock.release(new Set([outer]))
    expect(local.isInjected(a)).toBe(false)
    expect(local.isRecorded(TimerA)).toBe(false)
    expect(local.isInjected(b)).toBe(true)
    // What has no owner stays.
    expect(local.isInjected(free)).toBe(true)
    expect(local.isRecorded(TimerFree)).toBe(true)

    container.release(new Set([inner]))
    expect(local.isInjected(b)).toBe(false)
  })

  it('ends the ownership when the call throws', () => {
    const container = new Container()
    const local = new Ctx(container, new Clock())
    const after = createSlice(0, 'after')
    const owner = {}

    expect(() =>
      container.own(owner, () => {
        throw new Error('setup failed')
      })
    ).toThrow('setup failed')
    local.inject(after)

    container.release(new Set([owner]))
    expect(local.isInjected(after)).toBe(true)
  })
})
