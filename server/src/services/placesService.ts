import axios from 'axios';
import type { GeoCoords } from '@trip-engine/shared';

// Places API (New) — https://developers.google.com/maps/documentation/places/web-service/op-overview
// All v1 calls use POST/GET to places.googleapis.com/v1, authenticated via
// X-Goog-Api-Key, with X-Goog-FieldMask specifying which fields the response
// should include (mandatory).
//
// We use a single `searchText` call to fetch everything we need (id +
// coords + first photo reference) and cache the combined result so a
// downstream getPhotoUrl + getCoords for the same query share one round trip.

const PLACES_V1 = 'https://places.googleapis.com/v1';
// Static Maps is a separate, still-supported product; leave it alone.
const STATIC_MAPS_BASE = 'https://maps.googleapis.com/maps/api/staticmap';

interface PlaceData {
  id: string | null;
  coords: GeoCoords | null;
  photoUrl: string | null;
}

const placeCache = new Map<string, PlaceData | null>();

function apiKey(): string {
  const k = process.env.GOOGLE_MAPS_API_KEY;
  if (!k) throw new Error('GOOGLE_MAPS_API_KEY not set');
  return k;
}

// Fetch id, coords and the first photo URL for a free-text query.
// Cached for the lifetime of the process.
async function searchPlace(query: string): Promise<PlaceData | null> {
  if (placeCache.has(query)) return placeCache.get(query) ?? null;

  try {
    const resp = await axios.post(
      `${PLACES_V1}/places:searchText`,
      { textQuery: query, pageSize: 1 },
      {
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey(),
          // The new API requires a FieldMask declaring exactly what to return —
          // there is no default. We ask for id + location + photos[].name.
          'X-Goog-FieldMask': 'places.id,places.location,places.photos.name',
        },
      }
    );

    const place = resp.data?.places?.[0];
    if (!place) {
      placeCache.set(query, null);
      return null;
    }

    // Photo URLs in v1 follow this shape; the URL itself is directly usable in
    // <img src=...> (the endpoint returns the image bytes via redirect).
    const photoName: string | undefined = place.photos?.[0]?.name;
    const photoUrl = photoName
      ? `${PLACES_V1}/${photoName}/media?maxWidthPx=800&key=${apiKey()}`
      : null;

    const coords: GeoCoords | null = place.location
      ? { lat: place.location.latitude, lng: place.location.longitude }
      : null;

    const data: PlaceData = {
      id: place.id ?? null,
      coords,
      photoUrl,
    };
    placeCache.set(query, data);
    return data;
  } catch (err) {
    const status = (err as { response?: { status?: number } }).response?.status;
    const body = (err as { response?: { data?: unknown } }).response?.data;
    console.error('searchPlace error', { query, status, body });
    placeCache.set(query, null);
    return null;
  }
}

// Find the Place ID for a location name. Bias is accepted for API
// compatibility but not currently forwarded — locationBias has a different
// shape in v1; add when a caller actually needs it.
export async function findPlaceId(
  query: string,
  _bias?: { lat: number; lng: number; radiusKm?: number }
): Promise<string | null> {
  const data = await searchPlace(query);
  return data?.id ?? null;
}

// Returns a URL pointing to a Place photo. Returns null if no photo is
// available for the query.
export async function getPhotoUrl(query: string): Promise<string | null> {
  const data = await searchPlace(query);
  return data?.photoUrl ?? null;
}

// Geocode a place name to coords via the same searchText call.
export async function getCoords(query: string): Promise<GeoCoords | null> {
  const data = await searchPlace(query);
  return data?.coords ?? null;
}

// Static Maps — separate, still-active product. Builds a URL that renders a
// 600x300 route preview from origin → destination.
export function getStaticMapUrl(origin: GeoCoords, destination: GeoCoords): string {
  const params = new URLSearchParams({
    size: '600x300',
    maptype: 'roadmap',
    style: 'feature:poi|visibility:off',
    markers: `color:0x4ade80|${origin.lat},${origin.lng}`,
    path: `color:0x4ade80|weight:4|${origin.lat},${origin.lng}|${destination.lat},${destination.lng}`,
    key: apiKey(),
  });
  params.append('markers', `color:0x60a5fa|${destination.lat},${destination.lng}`);
  return `${STATIC_MAPS_BASE}?${params.toString()}`;
}
