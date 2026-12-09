"use client";

import Link from "next/link";
import { useAuth } from "../context/AuthContext";
import { useCart } from "../context/CartContext";

export default function SiteHeader() {
  const { items } = useCart();
  const { loading, email, signIn, signOut } = useAuth();

  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-5">
        <Link href="/" className="text-2xl font-bold text-gray-900">
          My Store
        </Link>

        <nav className="flex items-center gap-5 text-sm sm:gap-7 sm:text-base">
          <Link href="/" className="text-gray-700 hover:text-gray-900">
            Home
          </Link>

          <Link
            href="/products"
            className="text-gray-700 hover:text-gray-900"
          >
            Products
          </Link>

          <Link
            href="/cart"
            className="text-gray-700 hover:text-gray-900"
          >
            Cart ({items.length})
          </Link>

          {!loading && email && (
            <Link
              href="/orders"
              className="text-gray-700 hover:text-gray-900"
            >
              Orders
            </Link>
          )}

          {!loading &&
            (email ? (
              <span className="flex items-center gap-3">
                <span className="hidden max-w-40 truncate text-gray-500 sm:inline">
                  {email}
                </span>
                <button
                  onClick={signOut}
                  className="text-gray-700 hover:text-gray-900"
                >
                  Sign out
                </button>
              </span>
            ) : (
              <button
                onClick={() => signIn()}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-gray-800 hover:border-gray-400"
              >
                Sign in
              </button>
            ))}
        </nav>
      </div>
    </header>
  );
}
