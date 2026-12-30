-- Local development and CI seed data. Runs after migrations on
-- `supabase start` (first run) and `supabase db reset`. Never runs on the
-- hosted project.
--
-- Sample vendor profiles (Slice 6): three per category (five bakers,
-- for the inquiry-to-five-vendors test), in Toronto, Vancouver and Chicago. All businesses are fictional. Emails and websites
-- use example.com (reserved for testing, so nothing real is ever contacted)
-- and phone numbers use the fictional 555-01xx range.

insert into public.vendors (business_name, category, city, contact_email, phone, website, description) values
  -- Bakers
  ('Sweet Layers Bakery', 'bakers', 'Toronto', 'hello@sweetlayers.example.com', '(416) 555-0101', 'https://sweetlayers.example.com',
   'Custom buttercream wedding cakes, cupcake towers and gluten-free tastings. Delivery and setup across the city.'),
  ('Sugar & Lace Cakes', 'bakers', 'Vancouver', 'orders@sugarandlace.example.com', '(604) 555-0102', 'https://sugarandlace.example.com',
   'Hand-piped lace details and sugar flowers on tiered celebration cakes. Private tastings by appointment.'),
  ('Windy City Wedding Cakes', 'bakers', 'Chicago', 'cakes@windycitycakes.example.com', '(312) 555-0103', 'https://windycitycakes.example.com',
   'Classic and modern wedding cakes, dessert tables and late-night cookie bars.'),
  ('Harbour Cake Studio', 'bakers', 'Vancouver', 'studio@harbourcakes.example.com', '(604) 555-0104', 'https://harbourcakes.example.com',
   'Minimalist tiered cakes with pressed flowers and seasonal fillings.'),
  ('Lakeside Patisserie', 'bakers', 'Chicago', 'bonjour@lakesidepatisserie.example.com', '(312) 555-0105', 'https://lakesidepatisserie.example.com',
   'French pastries, macaron towers and croquembouche for celebrations.'),

  -- Photographers
  ('Golden Hour Studio', 'photographers', 'Toronto', 'book@goldenhour.example.com', '(416) 555-0111', 'https://goldenhour.example.com',
   'Natural, documentary-style wedding and engagement photography. Full-day coverage and printed albums.'),
  ('Evergreen Lens Co.', 'photographers', 'Vancouver', 'hi@evergreenlens.example.com', '(604) 555-0112', 'https://evergreenlens.example.com',
   'Mountain and coastline portraits, elopements and intimate weddings. Drone footage available.'),
  ('Lakeshore Light Photography', 'photographers', 'Chicago', 'studio@lakeshorelight.example.com', '(312) 555-0113', 'https://lakeshorelight.example.com',
   'Editorial wedding photography with a second shooter included. Same-week sneak peeks.'),

  -- Florists
  ('Peony & Thistle Florals', 'florists', 'Toronto', 'flowers@peonythistle.example.com', '(416) 555-0121', 'https://peonythistle.example.com',
   'Romantic garden-style bouquets, arches and centrepieces using local seasonal blooms.'),
  ('Fern & Fog Flower Studio', 'florists', 'Vancouver', 'studio@fernandfog.example.com', '(604) 555-0122', 'https://fernandfog.example.com',
   'Lush greenery installations, dried flower bouquets and sustainable, foam-free designs.'),
  ('Bloom Theory', 'florists', 'Chicago', 'hello@bloomtheory.example.com', '(312) 555-0123', 'https://bloomtheory.example.com',
   'Modern floral design for weddings and corporate events, from boutonnieres to ceiling installations.'),

  -- Makeup artists
  ('Blush Bridal Beauty', 'makeup_artists', 'Toronto', 'book@blushbridal.example.com', '(416) 555-0131', 'https://blushbridal.example.com',
   'Long-wear bridal makeup, airbrush options and on-site touch-ups for the whole bridal party.'),
  ('Glow by Marisol', 'makeup_artists', 'Vancouver', 'marisol@glowby.example.com', '(604) 555-0132', 'https://glowby.example.com',
   'Soft, glowing bridal looks and trials in studio. Travels to venues across the Lower Mainland.'),
  ('Lash & Linen Makeup', 'makeup_artists', 'Chicago', 'team@lashandlinen.example.com', '(312) 555-0133', 'https://lashandlinen.example.com',
   'A team of artists for large bridal parties, including lash application and mature-skin specialists.'),

  -- Hairstylists
  ('Pinned & Pretty Hair', 'hairstylists', 'Toronto', 'hello@pinnedpretty.example.com', '(416) 555-0141', 'https://pinnedpretty.example.com',
   'Bridal updos, braids and veil placement. Trials available on weekday evenings.'),
  ('Coastal Curls Bridal Hair', 'hairstylists', 'Vancouver', 'book@coastalcurls.example.com', '(604) 555-0142', 'https://coastalcurls.example.com',
   'Effortless waves and curls that last through the dance floor. Extensions available.'),
  ('Braid & Bow Studio', 'hairstylists', 'Chicago', 'studio@braidandbow.example.com', '(312) 555-0143', 'https://braidandbow.example.com',
   'Textured hair specialists for brides, flower girls and the whole family.'),

  -- DJs
  ('Spin City Events', 'djs', 'Toronto', 'gigs@spincity.example.com', '(416) 555-0151', 'https://spincity.example.com',
   'Wedding DJs and MCs with lighting, photo booth add-ons and bilingual hosting.'),
  ('Northern Groove DJs', 'djs', 'Vancouver', 'hello@northerngroove.example.com', '(604) 555-0152', 'https://northerngroove.example.com',
   'Open-format DJs for ceremonies, cocktails and receptions, with wireless microphones included.'),
  ('Midway Mix DJ Co.', 'djs', 'Chicago', 'book@midwaymix.example.com', '(312) 555-0153', 'https://midwaymix.example.com',
   'Dance-floor specialists with custom playlists, uplighting and live saxophone.'),

  -- Caterers
  ('Harvest Table Catering', 'caterers', 'Toronto', 'events@harvesttable.example.com', '(416) 555-0161', 'https://harvesttable.example.com',
   'Farm-to-table plated dinners and family-style feasts. Vegan and halal menus available.'),
  ('Salt & Cedar Kitchen', 'caterers', 'Vancouver', 'catering@saltandcedar.example.com', '(604) 555-0162', 'https://saltandcedar.example.com',
   'West Coast seafood, grazing tables and late-night snacks for weddings of every size.'),
  ('Prairie Plate Catering', 'caterers', 'Chicago', 'hello@prairieplate.example.com', '(312) 555-0163', 'https://prairieplate.example.com',
   'Comfort-food buffets, carving stations and brunch receptions.'),

  -- Venues
  ('The Glasshouse Loft', 'venues', 'Toronto', 'tours@glasshouseloft.example.com', '(416) 555-0171', 'https://glasshouseloft.example.com',
   'A sunlit rooftop loft for up to 180 guests, with a skyline terrace for ceremonies.'),
  ('Seawall Pavilion', 'venues', 'Vancouver', 'events@seawallpavilion.example.com', '(604) 555-0172', 'https://seawallpavilion.example.com',
   'Waterfront pavilion with ocean views, seating 220 for dinner and dancing.'),
  ('The Foundry Hall', 'venues', 'Chicago', 'book@foundryhall.example.com', '(312) 555-0173', 'https://foundryhall.example.com',
   'Restored industrial hall with exposed brick and a private courtyard. Up to 300 guests.'),

  -- Decorators
  ('Velvet Arch Décor', 'decorators', 'Toronto', 'studio@velvetarch.example.com', '(416) 555-0181', 'https://velvetarch.example.com',
   'Ceremony arches, draping, candles and tablescapes. Rentals and full setup.'),
  ('Paper Moon Event Design', 'decorators', 'Vancouver', 'hello@papermoon.example.com', '(604) 555-0182', 'https://papermoon.example.com',
   'Whimsical paper installations, signage and balloon garlands for showers and receptions.'),
  ('Candle & Cloth Décor', 'decorators', 'Chicago', 'rentals@candleandcloth.example.com', '(312) 555-0183', 'https://candleandcloth.example.com',
   'Linen, candle and centrepiece rentals with design consultations.'),

  -- Transportation
  ('Queen Street Classic Cars', 'transportation', 'Toronto', 'rides@queenstreetclassic.example.com', '(416) 555-0191', 'https://queenstreetclassic.example.com',
   'Vintage Rolls-Royce and convertible rentals with a chauffeur for the wedding party.'),
  ('Harbour Shuttle Co.', 'transportation', 'Vancouver', 'book@harbourshuttle.example.com', '(604) 555-0192', 'https://harbourshuttle.example.com',
   'Guest shuttles and party buses between hotels, ceremony and reception.'),
  ('Gold Coast Trolley Rentals', 'transportation', 'Chicago', 'hello@goldcoasttrolley.example.com', '(312) 555-0193', 'https://goldcoasttrolley.example.com',
   'Classic trolleys and limousines for wedding parties and guest transfers.');

-- An unpublished profile: tests check it never appears in the directory.
insert into public.vendors (business_name, category, city, contact_email, description, is_published) values
  ('Hidden Draft Bakery', 'bakers', 'Toronto', 'draft@hidden.example.com', 'Not published yet.', false);
