export const cake = "/brand/birthday-cake.svg";
export const prayer = "May God renew your strength, fill your home with laughter and surprise you with the same joy you bring to our children.";
export const signature = "With love from your TPK family";

function artwork(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = src;
  });
}

// Draw only the greeting and local artwork. Dashboard records never enter the image.
export async function birthdayImage(name: string) {
  const [illustration, logo] = await Promise.all([
    artwork(cake), artwork("/brand/tpk-logo.png"),
    document.fonts.load("750 88px Outfit"), document.fonts.load("450 47px Outfit")
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.fillStyle = "#eae4ff";
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(0, 335);
  ctx.quadraticCurveTo(540, 445, 1080, 335);
  ctx.lineTo(1080, 1350);
  ctx.lineTo(0, 1350);
  ctx.fill();
  ctx.drawImage(illustration, 0, 20, 1080, 450);
  ctx.textAlign = "center";
  ctx.fillStyle = "#241f4b";
  ctx.font = "750 88px Outfit, sans-serif";
  ctx.fillText("Happy birthday,", 540, 585, 940);
  const salutation = name + "!";
  let size = 98;
  do {
    ctx.font = `750 ${size--}px Outfit, sans-serif`;
  } while (ctx.measureText(salutation).width > 945 && size > 48);
  ctx.fillStyle = "#59449b";
  ctx.fillText(salutation, 540, 690, 945);
  ctx.fillStyle = "#484461";
  ctx.font = "450 47px Outfit, sans-serif";
  const lines: string[] = [];
  for (const word of prayer.split(" ")) {
    const last = lines.length - 1;
    if (!lines.length || ctx.measureText(lines[last] + " " + word).width > 880) lines.push(word);
    else lines[last] += " " + word;
  }
  lines.forEach((line, i) => ctx.fillText(line, 540, 902 + (i - (lines.length - 1) / 2) * 65));
  ctx.fillStyle = "#241f4b";
  ctx.font = "650 45px Outfit, sans-serif";
  ctx.fillText(signature, 540, 1142, 950);
  ctx.drawImage(logo, 455, 1160, 170, 170);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Image unavailable")), "image/png");
  });
}
