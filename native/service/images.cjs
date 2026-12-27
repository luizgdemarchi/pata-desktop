const { PNG } = require("pngjs");
const jpeg = require("jpeg-js");

function bitmap(data, { width, height }) {
  if (!width || !height || width * height > 32 * 1024 * 1024 || data.length !== width * height * 4)
    throw Error("Bitmap inválido");
  return {
    isEmpty: () => false, getSize: () => ({ width, height }),
    toBitmap: () => Buffer.from(data),
    toPNG: () => PNG.sync.write({ data, width, height }),
  };
}
const nativeImage = {
  createFromBitmap: bitmap,
  createFromBuffer(bytes) {
    let image;
    if (bytes[0] === 255 && bytes[1] === 216)
      image = jpeg.decode(bytes, { maxResolutionInMP: 33, maxMemoryUsageInMB: 256, tolerantDecoding: false });
    else {
      if (bytes.length < 24 || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 32 * 1024 * 1024)
        throw Error("PNG inválido");
      image = PNG.sync.read(bytes);
    }
    return bitmap(image.data, image);
  },
};

function monitors() {
  return require("node-screenshots").Monitor.all();
}
function displays() {
  return monitors().map(m => {
    const scale = process.platform === "darwin" ? m.scaleFactor() : 1;
    return { id:m.id(), primary:m.isPrimary(), scaleFactor:scale,
      bounds:{x:m.x(),y:m.y(),width:m.width(),height:m.height()} };
  });
}
const screen = {
  getAllDisplays: displays,
  getPrimaryDisplay: () => displays().find(d => d.primary) ?? displays()[0],
  getDisplayNearestPoint({ x, y }) {
    try {
      return displays().find(({bounds:b}) => x >= b.x && x < b.x+b.width && y >= b.y && y < b.y+b.height) ?? {id:null};
    } catch { return {id:null}; }
  },
};
const desktopCapturer = {
  byId:true,
  async getSources({thumbnailSize, displayId}) {
    const monitor = monitors().find(m => m.id() === displayId);
    if (!monitor) return [];
    const source = await monitor.captureImage();
    const {width, height} = thumbnailSize;
    if (!width || !height || width * height > 1568 ** 2) throw Error("Dimensões inválidas");
    const original = PNG.sync.read(await source.toPng());
    const data = Buffer.alloc(width * height * 4);
    for (let y=0;y<height;y++) {
      const row = Math.floor((y+.5)*original.height/height)*original.width;
      for (let x=0;x<width;x++) {
        const index = row + Math.floor((x+.5)*original.width/width);
        data.writeUInt32LE(original.data.readUInt32LE(index*4), (y*width+x)*4);
      }
    }
    return [{display_id:String(displayId), thumbnail:bitmap(data, thumbnailSize)}];
  },
};
module.exports = { nativeImage, screen, desktopCapturer };
