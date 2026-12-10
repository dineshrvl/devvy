/**
 * Caption and hashtag helper: hashtags suggested from the caption's own words and a small built-in list
 * of topics, and checks against each platform's rules. All on the device: no AI, no lookups, so it says
 * plainly that it cannot know which tags are trending.
 */

/** Topic -> words that point to it, and tags commonly used for it. */
export const TOPICS: Record<string, { words: string[]; tags: string[] }> = {
  food: { words: ['food', 'recipe', 'cook', 'cooking', 'chef', 'kitchen', 'restaurant', 'cafe', 'dinner', 'lunch', 'breakfast', 'biryani', 'pizza', 'cake', 'bake', 'baking', 'tasty', 'delicious', 'chai', 'coffee', 'menu', 'dish', 'snack'],
    tags: ['#Foodie', '#FoodLover', '#HomeCooking', '#InstaFood', '#FoodPhotography', '#RecipeOfTheDay'] },
  travel: { words: ['travel', 'trip', 'beach', 'mountain', 'mountains', 'hike', 'trek', 'vacation', 'holiday', 'flight', 'explore', 'wanderlust', 'roadtrip', 'hotel', 'sunset', 'tour'],
    tags: ['#Travel', '#Wanderlust', '#TravelGram', '#ExploreMore', '#TravelDiaries', '#WeekendGetaway'] },
  fitness: { words: ['gym', 'workout', 'fitness', 'run', 'running', 'yoga', 'exercise', 'health', 'healthy', 'protein', 'weight', 'training', 'cardio', 'marathon'],
    tags: ['#Fitness', '#WorkoutMotivation', '#HealthyLiving', '#FitnessJourney', '#Yoga', '#GymLife'] },
  fashion: { words: ['outfit', 'fashion', 'style', 'dress', 'saree', 'kurta', 'ootd', 'wear', 'shoes', 'jewellery', 'jewelry', 'makeup', 'look'],
    tags: ['#OOTD', '#Fashion', '#StyleInspo', '#FashionBlogger', '#WhatIWore', '#Ethnicwear'] },
  beauty: { words: ['skincare', 'makeup', 'hair', 'salon', 'beauty', 'nails', 'glow', 'spa', 'facial'],
    tags: ['#Skincare', '#BeautyTips', '#MakeupLook', '#SelfCare', '#HairGoals', '#SalonLife'] },
  business: { words: ['business', 'startup', 'shop', 'store', 'sale', 'offer', 'discount', 'order', 'customer', 'brand', 'launch', 'entrepreneur', 'founder', 'small', 'local', 'handmade', 'delivery'],
    tags: ['#SmallBusiness', '#ShopLocal', '#SupportLocal', '#Entrepreneur', '#NewLaunch', '#ShopSmall'] },
  marketing: { words: ['marketing', 'content', 'social', 'media', 'seo', 'ads', 'growth', 'reels', 'creator', 'influencer', 'audience'],
    tags: ['#ContentCreator', '#DigitalMarketing', '#SocialMediaTips', '#ContentStrategy', '#CreatorEconomy', '#GrowthTips'] },
  tech: { words: ['tech', 'app', 'software', 'code', 'coding', 'ai', 'developer', 'gadget', 'phone', 'laptop', 'programming', 'data'],
    tags: ['#Tech', '#TechTips', '#Coding', '#Innovation', '#Gadgets', '#AI'] },
  education: { words: ['study', 'student', 'exam', 'college', 'school', 'learn', 'learning', 'class', 'notes', 'university', 'teacher', 'course', 'results', 'graduation'],
    tags: ['#StudentLife', '#StudyTips', '#StudyMotivation', '#Learning', '#ExamPrep', '#Education'] },
  career: { words: ['job', 'career', 'hiring', 'interview', 'resume', 'internship', 'promotion', 'work', 'team', 'office', 'leadership'],
    tags: ['#Hiring', '#CareerGrowth', '#JobSearch', '#Leadership', '#WorkLife', '#OpenToWork'] },
  photography: { words: ['photo', 'photography', 'camera', 'shot', 'portrait', 'lens', 'golden', 'clicked', 'capture'],
    tags: ['#Photography', '#PhotoOfTheDay', '#PortraitPhotography', '#ShotOnPhone', '#MobilePhotography', '#GoldenHour'] },
  art: { words: ['art', 'drawing', 'painting', 'sketch', 'artist', 'design', 'illustration', 'craft', 'diy'],
    tags: ['#ArtistsOnInstagram', '#Illustration', '#DIY', '#Handmade', '#Sketchbook', '#DesignInspiration'] },
  music: { words: ['music', 'song', 'singing', 'guitar', 'cover', 'dance', 'concert', 'playlist', 'beats'],
    tags: ['#Music', '#SingingCover', '#DanceVideo', '#NewMusic', '#Musician', '#LiveMusic'] },
  pets: { words: ['dog', 'cat', 'puppy', 'kitten', 'pet', 'pets', 'doggo'],
    tags: ['#DogsOfInstagram', '#CatsOfInstagram', '#PetLovers', '#Puppy', '#PetsOfInstagram'] },
  festival: { words: ['diwali', 'holi', 'eid', 'christmas', 'navratri', 'ganesh', 'pongal', 'onam', 'festival', 'wedding', 'celebration', 'party', 'birthday', 'anniversary'],
    tags: ['#Celebration', '#FestiveVibes', '#WeddingSeason', '#HappyDiwali', '#BirthdayVibes', '#FamilyTime'] },
  motivation: { words: ['motivation', 'goals', 'dream', 'success', 'mindset', 'inspire', 'hustle', 'grateful', 'gratitude', 'monday'],
    tags: ['#Motivation', '#Mindset', '#Goals', '#Inspiration', '#Gratitude', '#MondayMotivation'] },
  realestate: { words: ['property', 'flat', 'apartment', 'home', 'house', 'rent', 'realestate', 'villa', 'plot', 'interior'],
    tags: ['#RealEstate', '#DreamHome', '#HomeDecor', '#InteriorDesign', '#PropertyForSale', '#NewHome'] },
};

const STOP = new Set(('a an and are as at be been but by can could did do does for from had has have he her here his how i if in into is it its just me more my no not of on or our out so some than that the their them then there these they this to too up us very was we were what when where which who why will with you your yours about after again all also am any because before being both each few get got just like make made many most much new now only other over own same should such into today day time really still well want way going one two three').split(' '));

export interface HashtagPlan { platform: string; limit: number; advice: string; fold: number; captionLimit: number }
export const HASHTAG_PLATFORMS: Record<string, HashtagPlan> = {
  instagram: { platform: 'Instagram', limit: 5, advice: 'Instagram allows at most 5 hashtags a post (since December 2025). Pick the most specific.', fold: 125, captionLimit: 2200 },
  linkedin: { platform: 'LinkedIn', limit: 5, advice: 'Three to five hashtags is usual on LinkedIn.', fold: 210, captionLimit: 3000 },
  x: { platform: 'X', limit: 2, advice: 'One or two hashtags work best on X; they use up the 280 characters.', fold: 280, captionLimit: 280 },
  tiktok: { platform: 'TikTok', limit: 6, advice: 'A few specific hashtags plus one broad one is common on TikTok.', fold: 100, captionLimit: 4000 },
  youtube: { platform: 'YouTube', limit: 3, advice: 'YouTube shows the first three hashtags above the title; more than 15 and it ignores them all.', fold: 100, captionLimit: 5000 },
  facebook: { platform: 'Facebook', limit: 3, advice: 'Two or three hashtags are plenty on Facebook.', fold: 480, captionLimit: 63206 },
};

const camel = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/** Hashtags for a caption: its own strongest words first, then tags for the topics it mentions. */
export function suggestHashtags(caption: string, extra = ''): { fromWords: string[]; fromTopics: string[]; topics: string[] } {
  const words = (caption + ' ' + extra).toLowerCase().normalize('NFC').replace(/#[\p{L}\p{N}_]+/gu, ' ').match(/\p{L}[\p{L}\p{N}']*/gu) ?? [];
  const counts = new Map<string, number>();
  for (const w of words.map((x) => x.replace(/'s$|'/g, ''))) if (w.length > 3 && !STOP.has(w)) counts.set(w, (counts.get(w) ?? 0) + 1);
  const fromWords = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).slice(0, 8).map(([w]) => `#${camel(w)}`);
  const set = new Set(words);
  const topics = Object.entries(TOPICS).map(([id, t]) => ({ id, hits: t.words.filter((w) => set.has(w)).length })).filter((t) => t.hits).sort((a, b) => b.hits - a.hits).map((t) => t.id);
  const seen = new Set(fromWords.map((t) => t.toLowerCase()));
  const fromTopics: string[] = [];
  for (const id of topics.slice(0, 3)) for (const t of TOPICS[id].tags) if (!seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); fromTopics.push(t); }
  return { fromWords, fromTopics, topics };
}
