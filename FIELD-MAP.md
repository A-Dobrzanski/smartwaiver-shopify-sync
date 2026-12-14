# Asylum Skatepark Smartwaiver field map

Template: `6192c4818026c`

The current base mapper sends these standard Smartwaiver fields:

- Minor first/middle/last name
- Minor phone
- Minor DOB
- Minor address
- Guardian first/middle/last name
- Guardian phone
- Guardian DOB
- Guardian email
- Emergency contact first/last/phone
- Driver's license number/state

The expected custom field is:

- Parent/Guardian Relationship

Put its GUID into:

`SMARTWAIVER_GUARDIAN_RELATIONSHIP_GUID`

Signatures and electronic signature consent are intentionally not prefilled.

Every prefill gets an external ID:

`shopify_<numeric-order-id>`

That is the correlation key used when Smartwaiver sends the signed-waiver webhook back.
