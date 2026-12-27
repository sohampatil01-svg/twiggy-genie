import { useEffect, useState, type FormEvent } from 'react';
import { ALLERGEN_LABELS, DIET_LABELS } from '../lib/imagery.ts';
import type { City, CityDefaultLocation, Diet, UserProfile } from '../types.ts';

interface ProfileViewProps {
  user: UserProfile;
  cities: City[];
  cityCoords: Record<City, CityDefaultLocation>;
  diets: Diet[];
  allergens: string[];
  saving: boolean;
  onSave: (updates: {
    name: string;
    address: string;
    city: City;
    lat: number | null;
    lng: number | null;
    diet: Diet;
    allergens: string[];
    budget: number | null;
  }) => Promise<void>;
  onSignOut: () => void;
}

export function ProfileView({
  user,
  cities,
  cityCoords,
  diets,
  allergens,
  saving,
  onSave,
  onSignOut,
}: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [address, setAddress] = useState(user.address);
  const [city, setCity] = useState<City>(user.city);
  const [lat, setLat] = useState(user.lat !== null ? String(user.lat) : '');
  const [lng, setLng] = useState(user.lng !== null ? String(user.lng) : '');
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.budget !== null ? String(user.budget) : '');

  useEffect(() => {
    setName(user.name);
    setAddress(user.address);
    setCity(user.city);
    setLat(user.lat !== null ? String(user.lat) : '');
    setLng(user.lng !== null ? String(user.lng) : '');
    setDiet(user.diet);
    setSelectedAllergens(user.allergens);
    setBudget(user.budget !== null ? String(user.budget) : '');
  }, [user]);

  const handleCityChange = (nextCity: City) => {
    setCity(nextCity);
    const def = cityCoords[nextCity];
    if (def) {
      setLat(String(def.lat));
      setLng(String(def.lng));
      setAddress(def.label);
    }
  };

  const toggleAllergen = (item: string) => {
    setSelectedAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedLat = lat.trim() ? Number(lat.trim()) : null;
    const parsedLng = lng.trim() ? Number(lng.trim()) : null;
    const parsedBudget = budget.trim() ? Number(budget.trim()) : null;

    await onSave({
      name: name.trim() || user.name,
      address: address.trim(),
      city,
      lat: parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null,
      lng: parsedLng !== null && Number.isFinite(parsedLng) ? parsedLng : null,
      diet,
      allergens: selectedAllergens,
      budget: parsedBudget !== null && Number.isFinite(parsedBudget) && parsedBudget > 0
        ? Math.round(parsedBudget)
        : null,
    });
  };

  const cityDefault = cityCoords[city];

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#E4E6EB] pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14161A] tracking-tight">Profile & safety rules</h1>
          <p className="text-sm text-[#525866] mt-1">
            {user.email} · Signed in via{' '}
            {user.authProvider === 'google' ? 'Google' : user.authProvider === 'eval' ? 'eval token' : 'email'}
          </p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="px-4 py-2 text-sm font-medium text-[#525866] hover:text-[#A62B1F] border border-[#E4E6EB] bg-white rounded-md transition-colors whitespace-nowrap"
        >
          Sign out
        </button>
      </div>

      <form onSubmit={handleSubmit} className="bg-white border border-[#E4E6EB] rounded-lg p-6 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium text-[#14161A] mb-1.5">
              Full name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
            />
          </div>
          <div>
            <label htmlFor="prof-budget" className="block text-xs font-medium text-[#14161A] mb-1.5">
              Target budget per order (₹)
            </label>
            <input
              id="prof-budget"
              type="number"
              min={100}
              step={50}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="No limit"
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A] tabular-nums"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-city" className="block text-xs font-medium text-[#14161A] mb-1.5">
              Default city
            </label>
            <select
              id="prof-city"
              value={city}
              onChange={(e) => handleCityChange(e.target.value as City)}
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
            >
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {cityDefault && (
              <p className="text-xs text-[#525866] mt-1 tabular-nums">
                City center: {cityDefault.lat.toFixed(4)}, {cityDefault.lng.toFixed(4)}
              </p>
            )}
          </div>
          <div>
            <label htmlFor="prof-address" className="block text-xs font-medium text-[#14161A] mb-1.5">
              Delivery address
            </label>
            <input
              id="prof-address"
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street, neighborhood"
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-lat" className="block text-xs font-medium text-[#14161A] mb-1.5">
              Latitude (optional, used for ETA)
            </label>
            <input
              id="prof-lat"
              type="number"
              step="0.00001"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A] font-mono tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="prof-lng" className="block text-xs font-medium text-[#14161A] mb-1.5">
              Longitude (optional, used for ETA)
            </label>
            <input
              id="prof-lng"
              type="number"
              step="0.00001"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A] font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-[#E4E6EB]">
          <span className="block text-xs font-medium text-[#14161A] mb-2">
            Dietary requirement
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {diets.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDiet(d)}
                className={`py-2.5 px-3 text-sm font-medium rounded-md border transition-colors whitespace-nowrap ${
                  diet === d
                    ? 'bg-[#14161A] text-white border-[#14161A]'
                    : 'bg-white text-[#14161A] border-[#E4E6EB] hover:bg-[#F7F7F5]'
                }`}
              >
                {DIET_LABELS[d]}
              </button>
            ))}
          </div>
          <p className="text-xs text-[#525866] mt-2">
            Every search, menu check, cart addition, and order placement enforces your selected diet
            on the server.
          </p>
        </div>

        <div className="pt-4 border-t border-[#E4E6EB]">
          <span className="block text-xs font-medium text-[#14161A] mb-2.5">
            Allergens strictly blocked
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {allergens.map((a) => (
              <label
                key={a}
                className="flex items-center gap-2 text-sm text-[#14161A] cursor-pointer select-none"
              >
                <input
                  type="checkbox"
                  checked={selectedAllergens.includes(a)}
                  onChange={() => toggleAllergen(a)}
                  className="accent-[#C84B24] w-4 h-4 rounded"
                />
                <span>{ALLERGEN_LABELS[a] ?? a}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="pt-4 border-t border-[#E4E6EB] flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save preferences'}
          </button>
        </div>
      </form>
    </div>
  );
}
