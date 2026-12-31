/** The Liquid-shaped catalog the runner renders with. Prices are integer cents. */

export type CatalogImage = {
  id: number;
  src: string;
  width: number;
  height: number;
  alt: string;
};

export type CatalogOption = { name: string; values: string[] };

/** A 3D model media item (GLB). Shopify also serves a USDZ for iOS; the demo has the GLB only. */
export type CatalogModel = {
  id: number;
  src: string;
  alt: string;
  /** Byte size of the GLB, for the seed script's staged upload. */
  size: number;
  preview: CatalogImage;
};

export type CatalogVariant = {
  id: number;
  title: string;
  sku: string;
  available: boolean;
  price: number;
  compare_at_price: number | null;
  /** Option values in the product's option order. */
  options: string[];
  image_id: number | null;
};

/** Metafield values keyed by namespace, then key. `type` mirrors Shopify's metafield types. */
export type MetafieldValue = { type: string; value: unknown };
export type CatalogMetafields = Record<string, Record<string, MetafieldValue>>;

export type CatalogProduct = {
  id: number;
  handle: string;
  title: string;
  vendor: string;
  type: string;
  tags: string[];
  description_html: string;
  url: string;
  available: boolean;
  options: CatalogOption[];
  variants: CatalogVariant[];
  images: CatalogImage[];
  /** 3D media, shown after the first image like Shopify's default media order. */
  models: CatalogModel[];
  /** Collection handles the product belongs to. */
  collections: string[];
  created_at: string;
  metafields: CatalogMetafields;
};

export type CatalogCollection = {
  id: number;
  handle: string;
  title: string;
  description_html: string;
  url: string;
  image: CatalogImage | null;
  /** Product handles in the collection's manual order. */
  products: string[];
};

export type Catalog = {
  shop: {
    name: string;
    currency: string;
    money_format: string;
    money_with_currency_format: string;
  };
  products: CatalogProduct[];
  collections: CatalogCollection[];
  /** The store's Files library (shopify://shop_images/<name>.png), keyed by name. */
  files: Record<string, CatalogImage>;
  fetchedAt: string;
  source: 'live' | 'snapshot';
};
