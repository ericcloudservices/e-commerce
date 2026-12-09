import type { Cart, Order, Product } from "../types/product";
import { API_URL } from "./config";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function messageFrom(data: unknown): string | undefined {
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    if (typeof record.error === "string") return record.error;
    if (typeof record.message === "string") return record.message;
  }
  return undefined;
}

async function request<T>(
  path: string,
  options: { method?: string; token?: string | null } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${API_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // an empty or non-JSON body; handled below
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      messageFrom(data) ?? `Request failed (${response.status})`
    );
  }

  return data as T;
}

// ---- products (public) ----
export async function getProducts(): Promise<Product[]> {
  const data = await request<{ products: Product[] }>("/products");
  return data.products;
}

export async function getProduct(id: string): Promise<Product | null> {
  try {
    return await request<Product>(`/products/${encodeURIComponent(id)}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

// ---- signed-in routes (send the Cognito ID token) ----
export function saveProfile(token: string) {
  return request<{ sub: string; email: string; marketingOptIn: boolean }>(
    "/users/me",
    { method: "POST", token }
  );
}

export function getCart(token: string) {
  return request<Cart>("/cart", { token });
}

export function addCartItem(token: string, productId: number) {
  return request<Cart>(`/cart/items/${productId}`, { method: "PUT", token });
}

export function removeCartItem(token: string, productId: number) {
  return request<Cart>(`/cart/items/${productId}`, { method: "DELETE", token });
}

export function clearServerCart(token: string) {
  return request<Cart>("/cart", { method: "DELETE", token });
}

export async function getOrders(token: string): Promise<Order[]> {
  const data = await request<{ orders: Order[] }>("/orders", { token });
  return data.orders;
}

// Step 1 prices the cart on the server and returns an ID; step 2 asks Stripe for a payment page for that ID.
export async function createStripeSession(token: string): Promise<string> {
  const { checkoutId } = await request<{ checkoutId: string }>(
    "/cart/checkout",
    { method: "POST", token }
  );
  const { url } = await request<{ url: string }>(
    `/checkout/${encodeURIComponent(checkoutId)}`,
    { method: "POST", token }
  );
  return url;
}
