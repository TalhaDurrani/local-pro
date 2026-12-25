export const SERVICE_CATEGORIES = [
 {value:"Electrician",ur:"الیکٹریشن"},
 {value:"Plumber",ur:"پلمبر"},
 {value:"AC Technician",ur:"اے سی ٹیکنیشن"},
 {value:"Carpenter",ur:"بڑھئی"},
 {value:"Painter",ur:"پینٹر"},
 {value:"Cleaner",ur:"صفائی"},
 {value:"Mechanic",ur:"مکینک"},
 {value:"Appliance Technician",ur:"گھریلو مشینوں کی مرمت"},
 {value:"UPS / Solar Technician",ur:"یو پی ایس اور سولر"},
 {value:"Mason",ur:"مستری"},
 {value:"Welder",ur:"ویلڈر"},
 {value:"Gardener",ur:"مالی"},
 {value:"Pest Control",ur:"کیڑے مکوڑوں سے بچاؤ"},
 {value:"Home Maintenance",ur:"گھر کی دیکھ بھال"},
 {value:"Other",ur:"دیگر خدمات"}
] as const;
export function categoryLabel(value:string,ur:boolean) { return ur?(SERVICE_CATEGORIES.find(c=>c.value===value)?.ur||value):value; }
export function getGpsPosition():Promise<{lat:number;lng:number}>{
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation||!window.isSecureContext){reject(new Error("GPS needs a secure connection. Use a city or enter your address."));return;}
  navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lng:p.coords.longitude}),()=>reject(new Error("Location unavailable or permission denied. You can use a city or enter an address.")),{enableHighAccuracy:true,timeout:15000,maximumAge:30000});
 });
}
