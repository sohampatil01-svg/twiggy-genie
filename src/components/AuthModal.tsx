import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { apiFetch, setSessionToken } from '../lib/api.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import { ALLERGEN_LABELS, DIET_LABELS } from '../lib/imagery.ts';
import type { City, Diet, UserProfile } from '../types.ts';

interface AuthModalProps {
  open: boolean;
  cities: City[];
  diets: Diet[];
  allergens: string[];
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthModal({
  open,
  cities,
  diets,
  allergens,
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState<City>('Bengaluru');
  const [diet, setDiet] = useState<Diet>('nonveg');
  const [selectedAllergens, setSelectedAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState('');
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const toggleAllergen = (a: string) => {
    setSelectedAllergens((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: { email, password },
          tokenOverride: null,
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
        onClose();
      } else {
        const parsedBudget = budget.trim() ? Number(budget.trim()) : null;
        const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/signup', {
          method: 'POST',
          body: {
            name,
            email,
            password,
            city,
            diet,
            allergens: selectedAllergens,
            budget: parsedBudget && Number.isFinite(parsedBudget) ? Math.round(parsedBudget) : null,
            address: address.trim() || undefined,
          },
          tokenOverride: null,
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      setSessionToken(null);
      const res = await apiFetch<{ user: UserProfile }>('/api/auth/firebase', {
        method: 'POST',
        tokenOverride: idToken,
      });
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google sign-in could not be completed.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="relative w-full max-w-md max-h-[90vh] overflow-y-auto bg-white border border-[#E4E6EB] rounded-lg p-6">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 id="auth-modal-title" className="text-xl font-semibold text-[#14161A]">
              {mode === 'login' ? 'Sign in to Twiggy Genie' : 'Create your account'}
            </h2>
            <p className="text-sm text-[#525866] mt-1">
              {mode === 'login'
                ? 'Access your saved dietary rules, cart, and order history.'
                : 'Set your diet, allergens, and city once for every order.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-2 text-[#525866] hover:text-[#14161A] rounded-md transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F7F7F5] rounded-md mb-5">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`flex-1 py-2 text-sm font-medium rounded transition-colors whitespace-nowrap ${
              mode === 'login' ? 'bg-white text-[#14161A]' : 'text-[#525866] hover:text-[#14161A]'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError(null);
            }}
            className={`flex-1 py-2 text-sm font-medium rounded transition-colors whitespace-nowrap ${
              mode === 'signup' ? 'bg-white text-[#14161A]' : 'text-[#525866] hover:text-[#14161A]'
            }`}
          >
            Create account
          </button>
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={handleGoogleSignIn}
          className="w-full py-2.5 px-4 border border-[#E4E6EB] bg-white hover:bg-[#F7F7F5] text-sm font-medium text-[#14161A] rounded-md transition-colors disabled:opacity-60"
        >
          Continue with Google
        </button>

        <div className="flex items-center gap-3 my-4 text-xs text-[#525866]">
          <div className="flex-1 h-px bg-[#E4E6EB]" />
          <span>or use email</span>
          <div className="flex-1 h-px bg-[#E4E6EB]" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-medium text-[#14161A] mb-1.5" htmlFor="auth-name">
                Full name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#14161A] mb-1.5" htmlFor="auth-email">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#14161A] mb-1.5" htmlFor="auth-password">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={mode === 'signup' ? 6 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
              className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
            />
          </div>

          {mode === 'signup' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#14161A] mb-1.5" htmlFor="auth-city">
                    City
                  </label>
                  <select
                    id="auth-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value as City)}
                    className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                  >
                    {cities.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#14161A] mb-1.5" htmlFor="auth-diet">
                    Diet
                  </label>
                  <select
                    id="auth-diet"
                    value={diet}
                    onChange={(e) => setDiet(e.target.value as Diet)}
                    className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                  >
                    {diets.map((d) => (
                      <option key={d} value={d}>
                        {DIET_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#14161A] mb-1.5" htmlFor="auth-address">
                    Delivery address
                  </label>
                  <input
                    id="auth-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, area"
                    className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#14161A] mb-1.5" htmlFor="auth-budget">
                    Order budget (₹)
                  </label>
                  <input
                    id="auth-budget"
                    type="number"
                    min={100}
                    step={50}
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#14161A] mb-2">
                  Allergens to block
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {allergens.map((a) => (
                    <label
                      key={a}
                      className="flex items-center gap-2 text-sm text-[#14161A] select-none cursor-pointer"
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
            </>
          )}

          {error && (
            <p className="text-sm text-[#A62B1F] bg-[#FDF2F2] border border-[#F5C2C0] rounded-md px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-60"
          >
            {submitting
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
}
