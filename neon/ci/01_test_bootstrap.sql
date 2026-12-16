-- Insert profiles directly, no auth.users needed
INSERT INTO profiles (id, full_name, permissions_version) VALUES
  ('11111111-1111-1111-1111-111111111111', 'Test Admin', 1),
  ('22222222-2222-2222-2222-222222222222', 'Test Org Manager', 1),
  ('33333333-3333-3333-3333-333333333333', 'Test User', 1)
ON CONFLICT (id) DO NOTHING;

-- Then your actors / organization_members etc...
