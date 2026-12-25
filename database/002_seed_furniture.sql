-- KHVR-3: the five approved original models (same sizes as shared/approved-models.json).
INSERT INTO furniture (name, category, model_key, width_m, depth_m, height_m) VALUES
  ('Three-seat sofa', 'Seating',  'sofa_01',         2.000, 0.900, 0.850),
  ('Armchair',        'Seating',  'armchair_01',     0.850, 0.850, 0.900),
  ('Coffee table',    'Tables',   'coffee_table_01', 1.100, 0.600, 0.450),
  ('TV unit',         'Storage',  'tv_unit_01',      1.600, 0.400, 0.500),
  ('Floor lamp',      'Lighting', 'floor_lamp_01',   0.350, 0.350, 1.600)
ON CONFLICT (model_key) DO NOTHING;
