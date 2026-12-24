[out:json][timeout:120][bbox:1.400,103.812,1.448,103.860];
(
  way[highway~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$"];
  way[leisure~"^(park|garden|nature_reserve|golf_course|pitch)$"];
  relation[leisure~"^(park|nature_reserve|golf_course)$"];
  way[landuse~"^(grass|forest|recreation_ground|meadow|reservoir|basin|cemetery|military)$"];
  way[natural~"^(water|wood|scrub|wetland)$"];
  relation[natural=water];
  way[waterway~"^(river|canal|stream|drain)$"];
  way[building];
  relation[building];
  way[railway~"^(subway|light_rail)$"];
  node[railway=station];
  node[place~"^(suburb|neighbourhood|quarter)$"];
);
out geom qt;
