// Shapes returned by the store API. Prices are whole cents (500 = $5.00).
export type Product = {
  id: number;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  image: string | null; // path such as /images/test.png, served by CloudFront
};

export type Cart = {
  items: Product[];
  totalCents: number;
};

export type OrderItem = {
  name: string;
  priceCents: number;
  downloadUrl: string; // the private download link (also in the confirmation email)
};

export type Order = {
  createdAt: number; // seconds since 1970
  amountCents: number;
  currency: string;
  items: OrderItem[];
};
