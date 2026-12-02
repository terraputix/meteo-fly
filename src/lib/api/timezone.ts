import { fetchWeatherApi } from 'openmeteo';
import type { Location } from '#lib/api/types.js';

export const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

interface LocationMetadata {
  timezone: string;
  elevation?: number;
}

const metadataByLocation = new Map<string, Promise<LocationMetadata>>();

export async function resolveLocationMetadata(location: Location, signal?: AbortSignal): Promise<LocationMetadata> {
  signal?.throwIfAborted();
  const key = `${location.latitude},${location.longitude}`;
  let lookup = metadataByLocation.get(key);
  if (!lookup) {
    lookup = fetchWeatherApi(FORECAST_URL, { ...location, timezone: 'auto' })
      .then((responses) => {
        const timezone = responses[0]?.timezone();
        if (!timezone) throw new Error('Open-Meteo response is missing the location timezone');
        new Intl.DateTimeFormat('en', { timeZone: timezone });
        const elevation = responses[0].elevation();
        return { timezone, elevation: Number.isFinite(elevation) ? elevation : undefined };
      })
      .catch((error: unknown) => {
        metadataByLocation.delete(key);
        throw error;
      });
    metadataByLocation.set(key, lookup);
  }
  if (!signal) return lookup;

  // A cancelled chart must not cancel the other chart's shared lookup.
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    lookup.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
