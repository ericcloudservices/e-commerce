"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useAuth } from "./AuthContext";
import {
  addCartItem,
  ApiError,
  clearServerCart,
  getCart,
  removeCartItem,
} from "../lib/api";
import type { Cart, Product } from "../types/product";

// Signed out: the cart lives in this browser (localStorage). Signed in: the cart lives on the server, and anything
// in the browser cart is copied across at sign-in. These are digital downloads, so each product is in the cart once.
const STORAGE_KEY = "my-store-cart-v2";
const LEGACY_STORAGE_KEY = "my-store-cart";

type CartContextType = {
  items: Product[];
  totalCents: number;
  syncing: boolean;
  ready: boolean; // false while the first load of a signed-in cart is still in flight
  error: string | null;
  inCart: (productId: number) => boolean;
  addToCart: (product: Product) => Promise<boolean>;
  removeFromCart: (productId: number) => Promise<boolean>;
  clearCart: () => Promise<boolean>;
};

const CartContext = createContext<CartContextType | undefined>(undefined);

function isProduct(value: unknown): value is Product {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "number" &&
    typeof record.name === "string" &&
    typeof record.priceCents === "number" &&
    typeof record.currency === "string"
  );
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) {
    return "Your session expired. Please sign in again.";
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

export function CartProvider({ children }: { children: ReactNode }) {
  const { loading: authLoading, idToken } = useAuth();
  const signedIn = Boolean(idToken);

  const [guest, setGuest] = useState<Product[]>([]);
  const [guestLoaded, setGuestLoaded] = useState(false);
  const [server, setServer] = useState<Cart | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(null);
  const guestRef = useRef<Product[]>([]);
  const mutations = useRef(0); // bumped by every change, so a slow background load never overwrites a newer cart

  useEffect(() => {
    tokenRef.current = idToken;
  }, [idToken]);

  useEffect(() => {
    guestRef.current = guest;
  }, [guest]);

  // Load the browser cart once
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      const saved = localStorage.getItem(STORAGE_KEY);

      if (saved) {
        const parsed: unknown = JSON.parse(saved);

        if (Array.isArray(parsed)) {
          setGuest(parsed.filter(isProduct));
        }
      }
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // storage unavailable; the cart simply will not persist
      }
    } finally {
      setGuestLoaded(true);
    }
  }, []);

  // Save the browser cart
  useEffect(() => {
    if (!guestLoaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(guest));
    } catch {
      // storage unavailable; ignore
    }
  }, [guest, guestLoaded]);

  // When the visitor signs in: copy browser-cart items to the server cart, then use the server cart
  useEffect(() => {
    if (authLoading || !guestLoaded) return;

    if (!signedIn) {
      setServer(null);
      return;
    }

    const token = tokenRef.current;
    if (!token) return;

    let cancelled = false;
    const startedAt = mutations.current;
    setSyncing(true);

    (async () => {
      try {
        let cart: Cart | null = null;

        for (const item of guestRef.current) {
          cart = await addCartItem(token, item.id);
        }

        if (!cart) {
          cart = await getCart(token);
        }

        if (!cancelled) {
          setGuest([]);
          if (mutations.current === startedAt) {
            setServer(cart);
          }
        }
      } catch (caught) {
        if (!cancelled) setError(messageFor(caught));
      } finally {
        if (!cancelled) setSyncing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, guestLoaded, signedIn]);

  const addToCart = useCallback(async (product: Product) => {
    setError(null);
    const token = tokenRef.current;

    if (!token) {
      setGuest((current) =>
        current.some((item) => item.id === product.id)
          ? current
          : [...current, product]
      );
      return true;
    }

    mutations.current += 1;
    try {
      setServer(await addCartItem(token, product.id));
      return true;
    } catch (caught) {
      setError(messageFor(caught));
      return false;
    }
  }, []);

  const removeFromCart = useCallback(async (productId: number) => {
    setError(null);
    const token = tokenRef.current;

    if (!token) {
      setGuest((current) => current.filter((item) => item.id !== productId));
      return true;
    }

    mutations.current += 1;
    try {
      setServer(await removeCartItem(token, productId));
      return true;
    } catch (caught) {
      setError(messageFor(caught));
      return false;
    }
  }, []);

  const clearCart = useCallback(async () => {
    setError(null);
    setGuest([]);
    const token = tokenRef.current;

    if (!token) return true;

    mutations.current += 1;
    try {
      setServer(await clearServerCart(token));
      return true;
    } catch (caught) {
      setError(messageFor(caught));
      return false;
    }
  }, []);

  const items = signedIn && server ? server.items : guest;
  const totalCents =
    signedIn && server
      ? server.totalCents
      : guest.reduce((total, item) => total + item.priceCents, 0);

  const ready = !signedIn || server !== null || (!syncing && error !== null);

  const value = useMemo<CartContextType>(
    () => ({
      items,
      totalCents,
      syncing,
      ready,
      error,
      inCart: (productId: number) => items.some((item) => item.id === productId),
      addToCart,
      removeFromCart,
      clearCart,
    }),
    [items, totalCents, syncing, ready, error, addToCart, removeFromCart, clearCart]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);

  if (!context) {
    throw new Error("useCart must be used inside CartProvider");
  }

  return context;
}
