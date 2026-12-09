import {
  db,
  type Category,
  type Product,
  type Review,
  type SellerDashboard,
  type Store,
} from "@/lib/db";

export const PRODUCT_SELECT = `
  *,
  product_categories(name, slug),
  game_platforms(name, slug),
  seller_stores(name, slug, logo_url)
`;

export type ProductQuery = {
  type?: string | undefined;
  types?: string[] | undefined;
  categoryId?: string | undefined;
  platformId?: string | undefined;
  search?: string | undefined;
  sort?: "recent" | "price_asc" | "price_desc" | "rating" | "bestsellers" | undefined;
  limit?: number | undefined;
  featured?: boolean | undefined;
  bestseller?: boolean | undefined;
  free?: boolean | undefined;
  sellerId?: string | undefined;
};

export async function fetchProducts(query: ProductQuery = {}): Promise<Product[]> {
  let request = db.from("products").select(PRODUCT_SELECT).eq("status", "active");

  if (query.type) request = request.eq("type", query.type);
  if (query.types?.length) request = request.in("type", query.types);
  if (query.categoryId) request = request.eq("category_id", query.categoryId);
  if (query.platformId) request = request.eq("platform_id", query.platformId);
  if (query.sellerId) request = request.eq("seller_id", query.sellerId);
  if (query.featured) request = request.eq("is_featured", true);
  if (query.bestseller) request = request.eq("is_bestseller", true);
  if (query.free) request = request.eq("price_cents", 0);

  if (query.search?.trim()) {
    const term = query.search.trim().replace(/[%,()]/g, " ");
    request = request.or(`name.ilike.%${term}%,short_description.ilike.%${term}%`);
  }

  switch (query.sort) {
    case "price_asc":
      request = request.order("price_cents", { ascending: true });
      break;
    case "price_desc":
      request = request.order("price_cents", { ascending: false });
      break;
    case "rating":
      request = request.order("rating", { ascending: false });
      break;
    case "bestsellers":
      request = request.order("sales_count", { ascending: false });
      break;
    default:
      request = request.order("created_at", { ascending: false });
  }

  const { data, error } = await request.limit(query.limit ?? 24);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Product[];
}

export async function fetchProductBySlug(slug: string): Promise<Product | null> {
  const { data, error } = await db
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("slug", slug)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as Product) ?? null;
}

export async function fetchCategories(): Promise<Category[]> {
  const { data, error } = await db
    .from("product_categories")
    .select("*")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Category[];
}

export async function fetchPlatforms() {
  const { data, error } = await db
    .from("game_platforms")
    .select("*")
    .eq("is_active", true)
    .order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as { id: string; name: string; slug: string }[];
}

export async function fetchStores(limit = 8): Promise<Store[]> {
  const { data, error } = await db
    .from("seller_stores")
    .select("*")
    .eq("status", "active")
    .order("total_sales", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as Store[];
}

export async function fetchReviews(productId: string): Promise<Review[]> {
  const { data, error } = await db
    .from("reviews")
    .select("*")
    .eq("product_id", productId)
    .eq("is_visible", true)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  const reviews = (data ?? []) as Review[];
  const userIds = [...new Set(reviews.map((review) => review.user_id))];
  if (userIds.length > 0) {
    const { data: profiles } = await db
      .from("public_profiles")
      .select("id, username, display_name, avatar_url")
      .in("id", userIds);
    const byId = new Map(
      (
        (profiles ?? []) as {
          id: string;
          username: string;
          display_name: string | null;
          avatar_url: string | null;
        }[]
      ).map((profile) => [profile.id, profile]),
    );
    return reviews.map((review) => ({
      ...review,
      public_profiles: byId.get(review.user_id) ?? null,
    }));
  }
  return reviews;
}

export async function fetchOrder(orderId: string) {
  const { data, error } = await db
    .from("orders")
    .select("*, order_items(*)")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchMyOrders(userId: string) {
  const { data, error } = await db
    .from("orders")
    .select("*, order_items(*)")
    .eq("buyer_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function fetchMyDownloads(userId: string) {
  const { data, error } = await db
    .from("downloads")
    .select("*, products(name, slug)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function fetchMyFavorites(userId: string) {
  const { data, error } = await db
    .from("favorites")
    .select(`created_at, products(${PRODUCT_SELECT})`)
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function fetchSellerDashboard(userId: string): Promise<SellerDashboard> {
  const { data: seller } = await db
    .from("sellers")
    .select("id, display_name, status")
    .eq("user_id", userId)
    .maybeSingle();

  if (!seller) {
    return { seller: null, store: null, balance: null, products: [], payouts: [] };
  }

  const [storeResult, balanceResult, productsResult, payoutsResult] = await Promise.all([
    db.from("seller_stores").select("*").eq("seller_id", seller.id).maybeSingle(),
    db.from("seller_balances").select("*").eq("seller_id", seller.id).maybeSingle(),
    db
      .from("products")
      .select(PRODUCT_SELECT)
      .eq("seller_id", seller.id)
      .neq("external_source", "legas")
      .order("created_at", { ascending: false }),
    db
      .from("seller_payouts")
      .select(
        "id, amount_cents, fee_bps, fee_cents, net_cents, status, method, requested_at, rejection_reason",
      )
      .eq("seller_id", seller.id)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  return {
    seller: seller as SellerDashboard["seller"],
    store: (storeResult.data as Store | null) ?? null,
    balance: (balanceResult.data as SellerDashboard["balance"]) ?? null,
    products: (productsResult.data ?? []) as unknown as Product[],
    payouts: (payoutsResult.data ?? []) as SellerDashboard["payouts"],
  };
}

export async function fetchStoreBySlug(slug: string): Promise<Store | null> {
  const { data, error } = await db
    .from("seller_stores")
    .select("*")
    .eq("slug", slug)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Store | null) ?? null;
}

export async function fetchStoreProducts(sellerId: string): Promise<Product[]> {
  return fetchProducts({ sellerId, limit: 60 });
}

export async function fetchOrderDetail(orderId: string) {
  const { data, error } = await db
    .from("orders")
    .select("*, order_items(*, digital_keys!digital_keys_assigned_order_item_id_fkey(*))")
    .eq("id", orderId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchMyNotifications(userId: string) {
  const { data, error } = await db
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function fetchMyFavoriteIds(userId: string): Promise<string[]> {
  const { data, error } = await db.from("favorites").select("product_id").eq("user_id", userId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { product_id: string }[]).map((row) => row.product_id);
}

export async function fetchMyKeys(userId: string) {
  const { data: items, error: itemsError } = await db
    .from("order_items")
    .select("id, product_name, orders!inner(buyer_id)")
    .eq("orders.buyer_id", userId)
    .limit(200);
  if (itemsError) throw new Error(itemsError.message);

  const rows = (items ?? []) as unknown as { id: string; product_name: string }[];
  if (rows.length === 0) return [];
  const byItemId = new Map(rows.map((item) => [item.id, item.product_name]));

  const { data: keys, error: keysError } = await db
    .from("digital_keys")
    .select("id, key_value, assigned_order_item_id, delivered_at")
    .in(
      "assigned_order_item_id",
      rows.map((item) => item.id),
    )
    .order("delivered_at", { ascending: false });
  if (keysError) throw new Error(keysError.message);

  return (
    (keys ?? []) as {
      id: string;
      key_value: string;
      assigned_order_item_id: string;
      delivered_at: string | null;
    }[]
  ).map((key) => ({
    ...key,
    product_name: byItemId.get(key.assigned_order_item_id) ?? "Produto digital",
  }));
}

export async function fetchSellerSales(sellerId: string) {
  const { data, error } = await db
    .from("order_items")
    .select("*, orders(order_number, status, created_at, buyer_id)")
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  if (rows.length === 0) return rows;

  const { data: supplierProducts } = await db
    .from("products")
    .select("id")
    .in(
      "id",
      rows.map((row) => row.product_id),
    )
    .eq("external_source", "legas");
  const supplierIds = new Set(((supplierProducts ?? []) as { id: string }[]).map((row) => row.id));
  // Supplier products stay out of the seller account, except manual items
  // still awaiting delivery (the platform seller must confirm those).
  return rows
    .filter(
      (row) =>
        !supplierIds.has(row.product_id) ||
        (row as { delivery_status?: string }).delivery_status === "awaiting_seller",
    )
    .slice(0, 50);
}

export async function fetchSellerCommissions(sellerId: string) {
  const { data, error } = await db
    .from("commission_records")
    .select(
      "id, order_id, gross_cents, commission_cents, seller_net_cents, rate_basis_points, created_at",
    )
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  const records = data ?? [];
  if (records.length === 0) return records;

  // Commissions are shown only after the payment is approved. This also
  // hides any premature record left over from orders created before the
  // commission-on-payment fix (status still pending / never paid).
  const orderIds = [...new Set(records.map((record) => record.order_id).filter(Boolean))];
  const { data: orders } = await db.from("orders").select("id, status, paid_at").in("id", orderIds);
  const approvedOrderIds = new Set(
    (orders ?? [])
      .filter(
        (order) =>
          Boolean(order.paid_at) || ["paid", "processing", "delivered"].includes(order.status),
      )
      .map((order) => order.id),
  );
  return records.filter((record) => approvedOrderIds.has(record.order_id));
}

export async function fetchCommunityPosts() {
  const { data, error } = await db
    .from("posts")
    .select("*")
    .eq("status", "published")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);
  const posts = (data ?? []) as { user_id: string }[];
  const userIds = [...new Set(posts.map((post) => post.user_id))];
  if (userIds.length === 0) return [];
  const { data: profiles } = await db
    .from("public_profiles")
    .select("id, username, display_name, avatar_url")
    .in("id", userIds);
  const byId = new Map(
    (
      (profiles ?? []) as {
        id: string;
        username: string;
        display_name: string | null;
        avatar_url: string | null;
      }[]
    ).map((profile) => [profile.id, profile]),
  );
  return posts.map((post) => ({
    ...post,
    public_profiles: byId.get(post.user_id) ?? null,
  }));
}

export async function fetchAdminData() {
  const [sellers, products, payouts, orders] = await Promise.all([
    db
      .from("sellers")
      .select("id, user_id, status, display_name, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("products")
      .select("id, name, slug, status, price_cents, sales_count, seller_id, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("seller_payouts")
      .select(
        "id, seller_id, amount_cents, fee_bps, fee_cents, net_cents, status, method, requested_at",
      )
      .order("created_at", { ascending: false })
      .limit(50),
    db
      .from("orders")
      .select("id, order_number, buyer_id, status, total_cents, platform_fee_cents, created_at")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  return {
    sellers: sellers.data ?? [],
    products: products.data ?? [],
    payouts: payouts.data ?? [],
    orders: orders.data ?? [],
  };
}

export async function fetchAdminStats() {
  const [orders, products, users, sellers, payouts] = await Promise.all([
    db.from("orders").select("total_cents, platform_fee_cents, status, created_at").limit(1000),
    db.from("products").select("id, status").limit(1000),
    db.from("users").select("id").limit(1000),
    db.from("sellers").select("id, status").limit(1000),
    db.from("seller_payouts").select("amount_cents, status").limit(1000),
  ]);

  const orderRows = (orders.data ?? []) as {
    total_cents: number;
    platform_fee_cents: number;
    status: string;
  }[];
  const paid = orderRows.filter((order) =>
    ["paid", "processing", "delivered"].includes(order.status),
  );
  return {
    revenueCents: paid.reduce((total, order) => total + order.total_cents, 0),
    commissionCents: paid.reduce((total, order) => total + order.platform_fee_cents, 0),
    orderCount: orderRows.length,
    paidOrderCount: paid.length,
    productCount: (products.data ?? []).length,
    userCount: (users.data ?? []).length,
    sellerCount: (sellers.data ?? []).length,
    openPayouts: ((payouts.data ?? []) as { status: string }[]).filter(
      (payout) => payout.status === "requested",
    ).length,
  };
}
