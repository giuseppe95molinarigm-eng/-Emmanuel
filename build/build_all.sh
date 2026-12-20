#!/usr/bin/env bash
# Rebuild every deliverable from the markdown manuscripts into output/.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf output && mkdir output
node build/build.js manuscripts/solo-entrepreneur.md "output/The Solo Entrepreneur - Revised Edition 2026.docx"
node build/build.js manuscripts/organizing-your-life.md "output/Organizing Your Life for Productivity in 10 Simple Steps - Revised Edition 2026.docx"
node build/build.js manuscripts/salad-of-the-week.md "output/Salad of the Week 52 Amazing Salad Recipes - Revised Edition 2026.docx"
node build/build.js manuscripts/paleo-slow-cooker-chicken.md "output/41 Amazing Paleo Slow Cooker Chicken Recipes - Revised Edition 2026.docx"
node build/build.js manuscripts/book-blurbs.md "output/New Book Blurbs - All Four Titles.docx"
node build/build.js manuscripts/update-notes.md "output/Summary of Updates.docx"
node build/build.js manuscripts/blurb-solo-entrepreneur.md "output/The Solo Entrepreneur - New Book Description.docx"
node build/build.js manuscripts/blurb-organizing-your-life.md "output/Organizing Your Life for Productivity in 10 Simple Steps - New Book Description.docx"
node build/build.js manuscripts/blurb-salad-of-the-week.md "output/Salad of the Week 52 Amazing Salad Recipes - New Book Description.docx"
node build/build.js manuscripts/blurb-paleo-slow-cooker-chicken.md "output/41 Amazing Paleo Slow Cooker Chicken Recipes - New Book Description.docx"
python3 build/fix_bookmarks.py output/*.docx
