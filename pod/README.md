# Ablestore (print-on-demand)

- `designs/` 4500x5400 transparent print files and flat previews; `make_designs.py` renders them (fonts: Anton, Shrikhand, Playfair Display, Graduate, SIL OFL).
- `store.json` name, prices (proposed), payment links, contact email. `python3 build_store.py` writes the store into the repository root (published at getablestore.com).
- `company/` Paperclip company package. `launch.md` customer plan.

Original English slogan tees. Slogan trademarks and the `company/` and `launch.md` plans (written for the earlier
Arabic-word collection) have not been checked or updated.

## Printify (drafts, not published)
Shop 30317016, Bella+Canvas 3001 (blueprint 12), Monster Digital (29), front print scale 0.9.
Product IDs: offline 6b36a0a26336353dea01e46a, leftearly 6b36a0a2c8f7dfe2530be3b5, airplane 6b36a0a2a27c2b312001d44f (no size S),
softlife 6b36a0a26336353dea01e469,
 outofoffice 6b36a0a425db58b1130e8196, overthinking 6b36a0a4d063cd4c4503fdff.
The six earlier Arabic-word drafts are still in the shop.

Sizes go to 3XL. Quoted 2026-12-31: tee $11.77 (2XL $14.38, 3XL $16.77); standard shipping US $5.35, Germany $13.49. Price $28.

The other 94 designs are data in `catalog.py`; their Printify draft IDs are in `printify_ids.json`.
To add designs: edit `catalog.py`, run `make_designs.py`, create the mockup in `mockups/`, then `build_store.py`.
