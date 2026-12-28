# CineShelf – Movie, TV Show & Anime Tracker

A responsive, Criterion-inspired bookshelf web app to discover movies, TV shows, and anime via the TMDB API and organize your personal Watchlist and Watched collections. Syncs to the cloud with Supabase when logged in.

**Live Demo:** https://cineshelf-soham.netlify.app/

## Features
- Separate **Movies**, **TV Shows**, and **Anime** (both Anime Films & Series) shelves with beveled floating ledges and a **`View All`** toggle for per-row shelves
- **Cover View** (clean poster sleeves with hover captions & click-to-edit modal) and **Spine View** (Criterion-style matte vertical book spines)
- **Dark Charcoal** & **Light Archival Paper** theme toggle
- Search (with **Enter** key), **Genre** filter pills, and **Bulk Add** (TMDB auto-match, skips duplicates)
- Details modal with **Indian streaming providers**, **YouTube trailer**, and **More Like This** recommendations
- **1–5 star ratings**, clickable **TV/Anime Season chips** (`S1`, `S2`, `S3`…), **Pick for Me** randomizer, **Rating filter**, **Sorting**, and **Export / Import JSON backup**
- **Login / Sign Up & Cloud Sync** powered by Supabase Auth & PostgreSQL (with Row-Level Security)
- Secure **Netlify Function proxy** (`/.netlify/functions/tmdb`) so `TMDB_API_KEY` never reaches the browser

## Tech Stack
- HTML5 & CSS3
- Vanilla JavaScript & jQuery
- TMDB API (v3) via Netlify Functions
- Supabase (Auth & PostgreSQL) + Browser LocalStorage

## Setup
1. Get a free API key from [themoviedb.org](https://www.themoviedb.org/settings/api).
2. Create a free project on [supabase.com](https://supabase.com), run the SQL schema for `public.shelf_items`, and enable RLS.
3. Copy `js/config.example.js` to `js/config.js` and add your **Supabase URL** and **Supabase publishable key**.
4. Deploy on **Netlify** (connected to your GitHub repo) and add `TMDB_API_KEY` under **Site configuration → Environment variables**.

## Architecture & Database Schema
[docs/architecture.jpeg]

*This product uses the TMDB API but is not endorsed or certified by TMDB.*