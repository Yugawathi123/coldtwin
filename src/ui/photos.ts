// Photos from Wikimedia Commons, all under CC0 or CC BY / BY-SA licences (see the footer credits).
export const img = (name: string) => `${import.meta.env.BASE_URL}img/${name}.jpg`

export const CREDITS = [
  {
    "name": "highway",
    "title": "Ströbele Trans Volvo FH.jpg",
    "author": "NotrucksNolife from FRANCE",
    "license": "CC BY 2.0",
    "page": "https://commons.wikimedia.org/wiki/File:Str%C3%B6bele_Trans_Volvo_FH.jpg"
  },
  {
    "name": "truck-1",
    "title": "Chereau-semiremorque-byRundvald.jpg",
    "author": "Rundvald",
    "license": "CC BY-SA 4.0",
    "page": "https://commons.wikimedia.org/wiki/File:Chereau-semiremorque-byRundvald.jpg"
  },
  {
    "name": "truck-2",
    "title": "Scania R500 Refrigerated Trailer - pulls in at Clonard, Co. Meath Ireland - May 2012 (7182447138).jpg",
    "author": "Peter Mooney",
    "license": "CC BY-SA 2.0",
    "page": "https://commons.wikimedia.org/wiki/File:Scania_R500_Refrigerated_Trailer_-_pulls_in_at_Clonard,_Co._Meath_Ireland_-_May_2012_(7182447138).jpg"
  },
  {
    "name": "truck-3",
    "title": "Red truck USA.JPG",
    "author": "PRA",
    "license": "CC BY-SA 3.0",
    "page": "https://commons.wikimedia.org/wiki/File:Red_truck_USA.JPG"
  },
  {
    "name": "banana",
    "title": "Bunch of bananas on sale.jpg",
    "author": "Wilfredo Rodríguez (Wilfredor)",
    "license": "CC0",
    "page": "https://commons.wikimedia.org/wiki/File:Bunch_of_bananas_on_sale.jpg"
  },
  {
    "name": "tomato",
    "title": "Solanum lycopersicum 'Aunt Ruby's German Green' (tomato) (SaatPilot).jpg",
    "author": "Steffen Bauer SaatPilot",
    "license": "CC BY 4.0",
    "page": "https://commons.wikimedia.org/wiki/File:Solanum_lycopersicum_%27Aunt_Ruby%27s_German_Green%27_(tomato)_(SaatPilot).jpg"
  },
  {
    "name": "mango",
    "title": "Red Mangoes at Barkin Dogo Market, Kaduna North 03.jpg",
    "author": "Samsule2",
    "license": "CC BY-SA 4.0",
    "page": "https://commons.wikimedia.org/wiki/File:Red_Mangoes_at_Barkin_Dogo_Market,_Kaduna_North_03.jpg"
  },
  {
    "name": "milk",
    "title": "Milk cup and bottle.JPG",
    "author": "Ladybesttruthful at Burmese Wikipedia",
    "license": "CC BY-SA 3.0",
    "page": "https://commons.wikimedia.org/wiki/File:Milk_cup_and_bottle.JPG"
  },
  {
    "name": "vaccine",
    "title": "AstraZeneca COVID-19 vaccine vials (4ml).jpg",
    "author": "Whispyhistory",
    "license": "CC BY-SA 4.0",
    "page": "https://commons.wikimedia.org/wiki/File:AstraZeneca_COVID-19_vaccine_vials_(4ml).jpg"
  },
  {
    "name": "esp32",
    "title": "ESP32 Espressif ESP-WROOM-32 Dev Board (2).jpg",
    "author": "Ubahnverleih",
    "license": "CC0",
    "page": "https://commons.wikimedia.org/wiki/File:ESP32_Espressif_ESP-WROOM-32_Dev_Board_(2).jpg"
  }
]

export const hasPhoto = (name: string) => CREDITS.some((c) => c.name === name)
