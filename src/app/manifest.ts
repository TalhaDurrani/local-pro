import type { MetadataRoute } from "next";
export default function manifest():MetadataRoute.Manifest{
  return {name:"ProLocal",short_name:"ProLocal",description:"Find local service professionals and manage your home maintenance.",start_url:"/",scope:"/",display:"standalone",background_color:"#f8f7f2",theme_color:"#123b32",lang:"en",icons:[
    {src:"/pwa-icon-192.png",sizes:"192x192",type:"image/png",purpose:"any"},
    {src:"/pwa-icon-512.png",sizes:"512x512",type:"image/png",purpose:"any"},
    {src:"/pwa-icon-maskable.png",sizes:"512x512",type:"image/png",purpose:"maskable"}
  ]};
}
