import { useState } from "react";
import { adminHome } from "../utils/adminAccess.js";
import NotificationBell from "./NotificationBell.jsx";
import { Link, NavLink, useNavigate, useSearchParams } from "react-router-dom";
import { useAuthStore } from "../stores/auth.store.js";
import { useCartStore } from "../stores/cart.store.js";
import Icon from "./Icon.jsx";
// Unread chats for the buyer's Messages icon (12-07)
import { useMessageUnread } from "../hooks/useUnread.js";

// Public top nav — SHOP.CO header: black announcement bar for guests,
// logo, text links, pill search, icon buttons. Links still switch by
// auth state and role, exactly like before the redesign.
const PublicNav = () => {
  // Phone drawer + phone search row
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  // Announcement bar — dismiss lasts for this page view only
  const [promo, setPromo] = useState(true);
  // Auth state plus logout plus redirect
  const { isAuthenticated, user, logout } = useAuthStore();
  // Cart count badge for buyers
  // Subscribes to the items, so the count changes the moment the cart does
  const cartCount = useCartStore((s) =>
    s.items.reduce((sum, i) => sum + i.quantity, 0),
  );
  const navigate = useNavigate();
  // Search box starts from the URL, so /browse?search=x shows "x"
  const [urlParams] = useSearchParams();
  const [query, setQuery] = useState(urlParams.get("search") || "");

  // Role flags — one place, read everywhere below
  const isSeller = user?.role === "SELLER";
  const isAdmin = user?.role === "ADMIN";
  // Cart only for logged-in buyers — guests log in first (Yoy, 11-17)
  const showCart = isAuthenticated && user?.role === "BUYER";
  // Buyers' chats with stores and PropeBuy Support; sellers use their sidebar
  const unread = useMessageUnread(showCart);

  // Logout clears session and lands on landing
  const handleLogout = () => {
    logout();
    setOpen(false);
    navigate("/");
  };

  // Search submits to Browse — the URL carries the term, so results
  // are shareable and Browse reads it as its single source of truth
  const submitSearch = (e) => {
    e.preventDefault();
    const q = query.trim();
    setSearchOpen(false);
    navigate(q ? `/browse?search=${encodeURIComponent(q)}` : "/browse");
  };

  // Role home for the logo tap — buyers browse, sellers dash, admins dash
  const homePath = !isAuthenticated
    ? "/"
    : isSeller
      ? "/seller/dashboard"
      : isAdmin
        ? adminHome(user)
        : "/browse";

  // Account icon target — login for guests, own area for members
  const accountPath = !isAuthenticated
    ? "/login/buyer"
    : isSeller
      ? "/seller/profile"
      : isAdmin
        ? adminHome(user)
        : "/profile";

  // Text links per state — guests see doors in, members see their pages
  const links = !isAuthenticated
    ? [
        { to: "/browse", label: "Shop" },
        { to: "/register", label: "Sell on PropeBuy" },
      ]
    : isSeller
      ? [
          { to: "/browse", label: "Shop" },
          { to: "/seller/dashboard", label: "Dashboard" },
        ]
      : isAdmin
        ? [
            { to: "/browse", label: "Shop" },
            { to: adminHome(user), label: "Admin Portal" },
          ]
        : [
            { to: "/browse", label: "Shop" },
            { to: "/orders", label: "My Orders" },
          ];

  // Shared NavLink look — black when active, 60% black otherwise
  const linkClass = ({ isActive }) =>
    `font-body text-base ${isActive ? "text-black font-medium" : "text-black/60 hover:text-black"}`;

  // Pill search field — reused by the desktop bar and the phone row
  const searchField = (
    <form onSubmit={submitSearch} className="relative w-full" role="search">
      <Icon
        name="search"
        size={22}
        className="absolute left-4 top-1/2 -translate-y-1/2 text-black/40 pointer-events-none"
      />
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search for local goods..."
        aria-label="Search products"
        className="w-full py-3 pl-12 pr-4 font-body text-sm"
      />
    </form>
  );

  return (
    <>
      {/* ── ANNOUNCEMENT BAR — guests only, like the reference ── */}
      {!isAuthenticated && promo && (
        <div className="bg-primary text-white">
          <div className="relative max-w-7xl mx-auto px-10 py-2.5 text-center font-body text-xs md:text-sm">
            Shop verified barangay sellers — pay cash or GCash.{" "}
            <Link to="/register" className="font-medium underline">
              Sign up now
            </Link>
            {/* Dismiss — desktop and phone */}
            <button
              onClick={() => setPromo(false)}
              aria-label="Close announcement"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1"
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        </div>
      )}

      {/* ── MAIN HEADER — sticky, white ── */}
      <header className="sticky top-0 z-50 bg-white border-b border-black/10">
        <div className="max-w-7xl mx-auto px-4 h-16 md:h-24 flex items-center gap-2 sm:gap-3 md:gap-10">
          {/* Phone menu button — left of the logo, reference layout */}
          <button
            onClick={() => setOpen(!open)}
            className="md:hidden p-1 -ml-1"
            aria-label={open ? "Close menu" : "Open menu"}
          >
            <Icon name={open ? "close" : "menu"} size={24} />
          </button>

          {/* Logo — display font, home follows role */}
          <Link
            to={homePath}
            className="font-logo text-lg min-[400px]:text-xl sm:text-2xl md:text-[30px] text-black shrink-0"
          >
            PropeBuy
          </Link>

          {/* Desktop text links */}
          <nav className="hidden md:flex items-center gap-6 shrink-0">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} className={linkClass}>
                {l.label}
              </NavLink>
            ))}
          </nav>

          {/* Desktop search — takes the free middle space */}
          <div className="hidden md:block flex-1 min-w-0">{searchField}</div>

          {/* Icon cluster — pushed right on phone. Tighter gaps under 400px so all 4 member icons fit a 360px screen (12-08) */}
          <div className="ml-auto md:ml-0 flex items-center gap-1 min-[400px]:gap-2 sm:gap-3 md:gap-4">
            {/* Phone search toggle */}
            <button
              onClick={() => setSearchOpen(!searchOpen)}
              className="md:hidden p-1"
              aria-label="Search"
            >
              <Icon name="search" size={24} />
            </button>
            {/* Messages with unread count — logged-in buyers only (12-07) */}
            {showCart && (
              <Link to="/messages" className="relative p-1" aria-label="Messages" title="Messages">
                <Icon name="chat" size={24} />
                {unread.total > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-danger text-white font-body text-[11px] font-bold flex items-center justify-center">
                    {unread.total}
                  </span>
                )}
              </Link>
            )}
            {/* Cart with live count — logged-in buyers only */}
            {showCart && (
              <Link to="/cart" className="relative p-1" aria-label="Cart">
                <Icon name="shopping_cart" size={24} />
                {cartCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-primary text-white font-body text-[11px] font-bold flex items-center justify-center">
                    {cartCount}
                  </span>
                )}
              </Link>
            )}
            {/* Saved notifications — members only */}
            {isAuthenticated && <NotificationBell />}
            {/* Guests: buyer login and seller login side by side */}
            {!isAuthenticated ? (
              <>
                <Link to="/login/buyer" className="p-1" aria-label="Buyer login" title="Buyer login">
                  <Icon name="person" size={24} />
                </Link>
                <Link to="/login/seller" className="p-1" aria-label="Seller login" title="Seller login">
                  <Icon name="storefront" size={24} />
                </Link>
              </>
            ) : (
              // Members: their own account area. On phones it sits in the
              // menu instead, so the Messages icon fits on a 390px screen
              <Link to={accountPath} className="hidden md:block p-1" aria-label="Account">
                <Icon name="person" size={24} />
              </Link>
            )}
            {/* Desktop logout — members only */}
            {isAuthenticated && (
              <button
                onClick={handleLogout}
                className="hidden md:block p-1 text-black/60 hover:text-danger"
                aria-label="Log out"
                title="Log out"
              >
                <Icon name="logout" size={24} />
              </button>
            )}
          </div>
        </div>

        {/* Phone search row */}
        {searchOpen && (
          <div className="md:hidden px-4 pb-3 pop-enter">{searchField}</div>
        )}

        {/* Phone drawer */}
        {open && (
          <nav className="md:hidden px-4 pb-5 pt-3 flex flex-col gap-4 border-t border-black/10 pop-enter">
            {/* Name plate proves login at a glance */}
            {isAuthenticated && (
              <p className="font-body text-sm text-passive">
                Hi, {user?.name || "member"}
              </p>
            )}
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                onClick={() => setOpen(false)}
                className={linkClass}
              >
                {l.label}
              </NavLink>
            ))}
            {/* Account lives here on phones (its icon is desktop-only) */}
            {isAuthenticated && (
              <NavLink to={accountPath} onClick={() => setOpen(false)} className={linkClass}>
                My account
              </NavLink>
            )}
            {/* Doors in for guests, door out for members */}
            {!isAuthenticated ? (
              // Two logins on one row, sign up full width below — fits a 390px phone
              <div className="grid grid-cols-2 gap-3 pt-2">
                <Link
                  to="/login/buyer"
                  onClick={() => setOpen(false)}
                  className="btn-outline py-3 text-center font-body font-medium"
                >
                  Buyer login
                </Link>
                <Link
                  to="/login/seller"
                  onClick={() => setOpen(false)}
                  className="btn-outline py-3 text-center font-body font-medium"
                >
                  Seller login
                </Link>
                <Link
                  to="/register"
                  onClick={() => setOpen(false)}
                  className="btn-primary col-span-2 py-3 text-center font-body font-medium"
                >
                  Sign up
                </Link>
              </div>
            ) : (
              <button
                onClick={handleLogout}
                className="flex items-center gap-2 font-body text-base text-black/60 hover:text-danger"
              >
                <Icon name="logout" />
                Log out
              </button>
            )}
          </nav>
        )}
      </header>
    </>
  );
};

export default PublicNav;
