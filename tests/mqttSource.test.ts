import { expect, it, vi } from 'vitest'
import { scenarioById } from '../src/data'
import { createSim } from '../src/sim/model'
import { MqttSource } from '../src/sources/MqttSource'

it('passes on only valid messages for its own truck', () => {
  const source = new MqttSource('ws://unused', 'A')
  const listener = vi.fn()
  source.onMessage(listener)
  const { msg } = createSim(scenarioById('normal'), 'A').step()
  source.receive(JSON.stringify(msg))
  source.receive(JSON.stringify({ ...msg, truckId: 'B' }))
  source.receive('{"v":1}')
  source.receive('not json')
  expect(listener).toHaveBeenCalledTimes(1)
})
