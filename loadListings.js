// ✅ This should be line 1 — DO NOT move it down
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm'

// ✅ Your Supabase credentials
const supabaseUrl = 'https://vqoirfycaqbaknfetdxj.supabase.co'
const supabaseAnonKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZxb2lyZnljYXFiYWtuZmV0ZHhqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NTIxNzA5NDgsImV4cCI6MjA2Nzc0Njk0OH0.PJaoaaMQkQmBIdRQLPs7rYWzxivhQloOm2Gd6UTc204'

// ✅ Create the Supabase client
export const supabase = createClient(supabaseUrl, supabaseAnonKey)

// ✅ Load camper listings
export async function loadListings() {
  const { data, error } = await supabase
    .from('Camper_listing')
    .select('camper_model,campground,site_number,image_url')
    .eq('status', 'approved')

  if (error) {
    throw error
  }

  return data
}
