// Moonlit Creel — species, zones and shop tables. Original names and values.
export const SPECIES = [
  { id:'minnow',  name:'Pale Minnow',     zone:0, rarity:0, kg:[0.1,0.4],  price:4,   fight:0.35, body:'#b8d8e8', fin:'#7fb3cc', stripe:'#e8f4fa', pattern:'plain' },
  { id:'perch',   name:'Ember Perch',     zone:0, rarity:0, kg:[0.4,1.1],  price:11,  fight:0.55, body:'#e88a4a', fin:'#c25e2e', stripe:'#8a3d1a', pattern:'bands' },
  { id:'dace',    name:'Silver Dace',     zone:1, rarity:0, kg:[0.5,1.4],  price:15,  fight:0.6,  body:'#cfd8dc', fin:'#90a4ae', stripe:'#5f7d8c', pattern:'line' },
  { id:'trout',   name:'Lantern Trout',   zone:1, rarity:1, kg:[0.9,2.6],  price:30,  fight:0.85, body:'#7fb069', fin:'#4a7c59', stripe:'#f2d492', pattern:'spots' },
  { id:'koi',     name:'Paper Koi',       zone:1, rarity:2, kg:[1.2,3.2],  price:58,  fight:0.9,  body:'#f6f1e7', fin:'#e4572e', stripe:'#e4572e', pattern:'patches' },
  { id:'bass',    name:'Brass Bass',      zone:2, rarity:1, kg:[1.6,4.2],  price:46,  fight:1.1,  body:'#c9a227', fin:'#8a6d1a', stripe:'#5c4a10', pattern:'bands' },
  { id:'eel',     name:'Velvet Eel',      zone:2, rarity:1, kg:[1.0,3.0],  price:52,  fight:1.2,  body:'#4a4e8f', fin:'#2e3266', stripe:'#9b8fd4', pattern:'eel' },
  { id:'sturgeon',name:'Moon Sturgeon',   zone:2, rarity:2, kg:[4.0,9.5],  price:120, fight:1.45, body:'#8d99ae', fin:'#5c677d', stripe:'#edf2f4', pattern:'plates' },
  { id:'angler',  name:'Gloam Angler',    zone:3, rarity:2, kg:[2.5,6.0],  price:150, fight:1.55, body:'#3d348b', fin:'#241d5e', stripe:'#f7e733', pattern:'glow' },
  { id:'levi',    name:'Creel Leviathan', zone:3, rarity:3, kg:[9.0,18.0], price:320, fight:1.9,  body:'#17616b', fin:'#0c3b42', stripe:'#f2c14e', pattern:'plates' },
];
export const ZONES = [
  { name:'Shallows',  x:[430,620],  color:'rgba(140,220,200,.20)' },
  { name:'Reed Bed',  x:[620,840],  color:'rgba(90,200,170,.18)' },
  { name:'Deep Pool', x:[840,1060], color:'rgba(70,130,220,.20)' },
  { name:'The Gloam', x:[1060,1240],color:'rgba(90,70,180,.24)' },
];
export const UPGRADES = [
  { id:'rod',  name:'Willow Rod',    icon:'🎣', desc:'Wider safe tension, steadier reel', costs:[60,140,280] },
  { id:'bait', name:'Glow Bait',     icon:'✨', desc:'Faster bites, rarer fish drawn in', costs:[50,120,240] },
  { id:'boat', name:'Lantern Skiff', icon:'⛵', desc:'+2 casts a day, +15% sale prices',  costs:[80,180,340] },
];
export const RARITY = ['Common','Uncommon','Rare','Legendary'];
export const RARITY_COLOR = ['#b8d8e8','#8fe3b0','#f2c14e','#ff8fb2'];
