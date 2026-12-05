import {
  fetchOverpassDataset,
  type WorldFetch,
} from '../main/motion/worldbuilder/sources';

const BBOX = {
  south: -26.2373,
  west: 27.9415,
  north: -26.2337,
  east: 27.9461,
};

function response(ok: boolean, status: number) {
  return {
    ok,
    status,
    json: async () => ({ elements: [] }),
    arrayBuffer: async () => new ArrayBuffer(0),
  };
}

describe('Worldbuilder Overpass requests', () => {
  it.each([
    ['network failure', async () => {
      throw new TypeError('fetch failed');
    }],
    ['HTTP 406', async () => response(false, 406)],
  ])(
    'uses the fallback endpoint after a primary %s',
    async (_label, failPrimary) => {
      const calls: Array<{
        url: string;
        init?: Parameters<WorldFetch>[1];
      }> = [];
      const fetchImpl: WorldFetch = async (url, init) => {
        calls.push({ url, init });
        if (calls.length === 1) return failPrimary();
        return response(true, 200);
      };

      const dataset = await fetchOverpassDataset(BBOX, { fetchImpl });

      expect(dataset.roads).toEqual([]);
      expect(calls.map(({ url }) => url)).toEqual([
        'https://overpass.kumi.systems/api/interpreter',
        'https://overpass-api.de/api/interpreter',
      ]);
      expect(calls[0].init?.headers).toMatchObject({
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'QedaMotionWorldbuilder/1.0',
      });
      expect(calls[0].init?.signal).toBeDefined();
    },
  );

  it('surfaces non-retryable query errors without contacting another host', async () => {
    const calls: string[] = [];
    const fetchImpl: WorldFetch = async (url) => {
      calls.push(url);
      return response(false, 400);
    };

    await expect(
      fetchOverpassDataset(BBOX, { fetchImpl }),
    ).rejects.toThrow(/Overpass rejected the map query .*HTTP 400/);
    expect(calls).toHaveLength(1);
  });
});
