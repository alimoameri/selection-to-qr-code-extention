const QrCode = (() => {
  const DATA_CODEWORDS = [19, 34, 55, 80, 108, 136, 156, 194, 232];
  const ECC_CODEWORDS_PER_BLOCK = [7, 10, 15, 20, 26, 18, 20, 24, 30];
  const BLOCKS = [1, 1, 1, 1, 1, 2, 2, 2, 2];
  const ALIGNMENT = [
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46]
  ];

  const GF_EXP = new Array(512);
  const GF_LOG = new Array(256);
  let value = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) {
      value ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }

  function gfMultiply(left, right) {
    if (left === 0 || right === 0) {
      return 0;
    }
    return GF_EXP[GF_LOG[left] + GF_LOG[right]];
  }

  function generatorPolynomial(degree) {
    let polynomial = [1];
    for (let i = 0; i < degree; i += 1) {
      const next = new Array(polynomial.length + 1).fill(0);
      for (let j = 0; j < polynomial.length; j += 1) {
        next[j] ^= gfMultiply(polynomial[j], 1);
        next[j + 1] ^= gfMultiply(polynomial[j], GF_EXP[i]);
      }
      polynomial = next;
    }
    return polynomial;
  }

  function reedSolomonRemainder(data, degree) {
    const generator = generatorPolynomial(degree);
    const remainder = new Array(degree).fill(0);
    for (const byte of data) {
      const factor = byte ^ remainder.shift();
      remainder.push(0);
      for (let i = 0; i < degree; i += 1) {
        remainder[i] ^= gfMultiply(generator[i + 1], factor);
      }
    }
    return remainder;
  }

  class BitBuffer {
    constructor() {
      this.bits = [];
    }

    append(value, length) {
      for (let i = length - 1; i >= 0; i -= 1) {
        this.bits.push((value >>> i) & 1);
      }
    }

    toCodewords(dataCodewords) {
      const capacity = dataCodewords * 8;
      const terminator = Math.min(4, capacity - this.bits.length);
      for (let i = 0; i < terminator; i += 1) {
        this.bits.push(0);
      }
      while (this.bits.length % 8 !== 0) {
        this.bits.push(0);
      }

      const codewords = [];
      for (let i = 0; i < this.bits.length; i += 8) {
        let byte = 0;
        for (let j = 0; j < 8; j += 1) {
          byte = (byte << 1) | this.bits[i + j];
        }
        codewords.push(byte);
      }

      for (let pad = 0xec; codewords.length < dataCodewords; pad ^= 0xec ^ 0x11) {
        codewords.push(pad);
      }
      return codewords;
    }
  }

  function selectVersion(byteLength) {
    for (let version = 1; version <= DATA_CODEWORDS.length; version += 1) {
      if (4 + 8 + byteLength * 8 <= DATA_CODEWORDS[version - 1] * 8) {
        return version;
      }
    }
    throw new Error("Selected text is too long for this extension. Try a shorter selection.");
  }

  function makeDataCodewords(text, version) {
    const bytes = Array.from(new TextEncoder().encode(text));
    if (bytes.length > 255) {
      throw new Error("Selected text is too long for this extension. Try a shorter selection.");
    }

    const buffer = new BitBuffer();
    buffer.append(0b0100, 4);
    buffer.append(bytes.length, 8);
    for (const byte of bytes) {
      buffer.append(byte, 8);
    }
    return buffer.toCodewords(DATA_CODEWORDS[version - 1]);
  }

  function splitBlocks(data, version) {
    const blockCount = BLOCKS[version - 1];
    if (blockCount === 1) {
      return [data];
    }

    const blockSize = Math.floor(data.length / blockCount);
    const remainder = data.length % blockCount;
    const blocks = [];
    let offset = 0;
    for (let i = 0; i < blockCount; i += 1) {
      const size = blockSize + (i >= blockCount - remainder ? 1 : 0);
      blocks.push(data.slice(offset, offset + size));
      offset += size;
    }
    return blocks;
  }

  function interleaveBlocks(dataBlocks, eccBlocks) {
    const codewords = [];
    const maxData = Math.max(...dataBlocks.map((block) => block.length));
    for (let i = 0; i < maxData; i += 1) {
      for (const block of dataBlocks) {
        if (i < block.length) {
          codewords.push(block[i]);
        }
      }
    }

    const eccLength = eccBlocks[0].length;
    for (let i = 0; i < eccLength; i += 1) {
      for (const block of eccBlocks) {
        codewords.push(block[i]);
      }
    }
    return codewords;
  }

  function createMatrix(size) {
    return {
      modules: Array.from({ length: size }, () => new Array(size).fill(false)),
      reserved: Array.from({ length: size }, () => new Array(size).fill(false))
    };
  }

  function setModule(matrix, row, col, dark, reserved = true) {
    if (row < 0 || col < 0 || row >= matrix.modules.length || col >= matrix.modules.length) {
      return;
    }
    matrix.modules[row][col] = Boolean(dark);
    if (reserved) {
      matrix.reserved[row][col] = true;
    }
  }

  function drawFinder(matrix, row, col) {
    for (let y = -1; y <= 7; y += 1) {
      for (let x = -1; x <= 7; x += 1) {
        const distance = Math.max(Math.abs(y - 3), Math.abs(x - 3));
        setModule(matrix, row + y, col + x, distance !== 1 && distance <= 3);
      }
    }
  }

  function drawAlignment(matrix, centerRow, centerCol) {
    for (let y = -2; y <= 2; y += 1) {
      for (let x = -2; x <= 2; x += 1) {
        const distance = Math.max(Math.abs(y), Math.abs(x));
        setModule(matrix, centerRow + y, centerCol + x, distance !== 1);
      }
    }
  }

  function drawFunctionPatterns(matrix, version) {
    const size = matrix.modules.length;
    drawFinder(matrix, 0, 0);
    drawFinder(matrix, 0, size - 7);
    drawFinder(matrix, size - 7, 0);

    for (let i = 8; i < size - 8; i += 1) {
      setModule(matrix, 6, i, i % 2 === 0);
      setModule(matrix, i, 6, i % 2 === 0);
    }

    for (const row of ALIGNMENT[version - 1]) {
      for (const col of ALIGNMENT[version - 1]) {
        if (matrix.reserved[row][col]) {
          continue;
        }
        drawAlignment(matrix, row, col);
      }
    }

    setModule(matrix, size - 8, 8, true);

    for (let i = 0; i < 9; i += 1) {
      if (i !== 6) {
        matrix.reserved[8][i] = true;
        matrix.reserved[i][8] = true;
      }
    }
    for (let i = 0; i < 8; i += 1) {
      matrix.reserved[8][size - 1 - i] = true;
      matrix.reserved[size - 1 - i][8] = true;
    }

    if (version >= 7) {
      const bits = versionBits(version);
      for (let i = 0; i < 18; i += 1) {
        const bit = ((bits >>> i) & 1) === 1;
        setModule(matrix, Math.floor(i / 3), size - 11 + (i % 3), bit);
        setModule(matrix, size - 11 + (i % 3), Math.floor(i / 3), bit);
      }
    }
  }

  function drawCodewords(matrix, codewords) {
    const size = matrix.modules.length;
    const bits = [];
    for (const codeword of codewords) {
      for (let i = 7; i >= 0; i -= 1) {
        bits.push(((codeword >>> i) & 1) === 1);
      }
    }

    let bitIndex = 0;
    let upward = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) {
        col -= 1;
      }
      for (let count = 0; count < size; count += 1) {
        const row = upward ? size - 1 - count : count;
        for (let c = 0; c < 2; c += 1) {
          const targetCol = col - c;
          if (!matrix.reserved[row][targetCol]) {
            matrix.modules[row][targetCol] = bitIndex < bits.length ? bits[bitIndex] : false;
            bitIndex += 1;
          }
        }
      }
      upward = !upward;
    }
  }

  function maskBit(mask, row, col) {
    switch (mask) {
      case 0: return (row + col) % 2 === 0;
      case 1: return row % 2 === 0;
      case 2: return col % 3 === 0;
      case 3: return (row + col) % 3 === 0;
      case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
      case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
      case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
      case 7: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function applyMask(matrix, mask) {
    const size = matrix.modules.length;
    const masked = matrix.modules.map((row) => row.slice());
    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        if (!matrix.reserved[row][col] && maskBit(mask, row, col)) {
          masked[row][col] = !masked[row][col];
        }
      }
    }
    return masked;
  }

  function penalty(modules) {
    const size = modules.length;
    let score = 0;

    for (let row = 0; row < size; row += 1) {
      let runColor = modules[row][0];
      let runLength = 1;
      for (let col = 1; col < size; col += 1) {
        if (modules[row][col] === runColor) {
          runLength += 1;
        } else {
          if (runLength >= 5) {
            score += 3 + runLength - 5;
          }
          runColor = modules[row][col];
          runLength = 1;
        }
      }
      if (runLength >= 5) {
        score += 3 + runLength - 5;
      }
    }

    for (let col = 0; col < size; col += 1) {
      let runColor = modules[0][col];
      let runLength = 1;
      for (let row = 1; row < size; row += 1) {
        if (modules[row][col] === runColor) {
          runLength += 1;
        } else {
          if (runLength >= 5) {
            score += 3 + runLength - 5;
          }
          runColor = modules[row][col];
          runLength = 1;
        }
      }
      if (runLength >= 5) {
        score += 3 + runLength - 5;
      }
    }

    for (let row = 0; row < size - 1; row += 1) {
      for (let col = 0; col < size - 1; col += 1) {
        const color = modules[row][col];
        if (
          modules[row][col + 1] === color &&
          modules[row + 1][col] === color &&
          modules[row + 1][col + 1] === color
        ) {
          score += 3;
        }
      }
    }

    const patternA = "10111010000";
    const patternB = "00001011101";
    for (let row = 0; row < size; row += 1) {
      const line = modules[row].map((bit) => (bit ? "1" : "0")).join("");
      score += countPattern(line, patternA) * 40 + countPattern(line, patternB) * 40;
    }
    for (let col = 0; col < size; col += 1) {
      let line = "";
      for (let row = 0; row < size; row += 1) {
        line += modules[row][col] ? "1" : "0";
      }
      score += countPattern(line, patternA) * 40 + countPattern(line, patternB) * 40;
    }

    const dark = modules.flat().filter(Boolean).length;
    const percent = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(percent - 50) / 5) * 10;
    return score;
  }

  function countPattern(line, pattern) {
    let count = 0;
    for (let index = line.indexOf(pattern); index !== -1; index = line.indexOf(pattern, index + 1)) {
      count += 1;
    }
    return count;
  }

  function formatBits(mask) {
    let data = (0b01 << 3) | mask;
    let bits = data << 10;
    const generator = 0b10100110111;
    for (let i = 14; i >= 10; i -= 1) {
      if ((bits >>> i) & 1) {
        bits ^= generator << (i - 10);
      }
    }
    return (((data << 10) | bits) ^ 0b101010000010010) & 0x7fff;
  }

  function versionBits(version) {
    let bits = version << 12;
    const generator = 0b1111100100101;
    for (let i = 17; i >= 12; i -= 1) {
      if ((bits >>> i) & 1) {
        bits ^= generator << (i - 12);
      }
    }
    return (version << 12) | bits;
  }

  function drawFormatBits(modules, mask) {
    const size = modules.length;
    const bits = formatBits(mask);

    for (let i = 0; i <= 5; i += 1) {
      modules[8][i] = ((bits >>> i) & 1) === 1;
    }
    modules[8][7] = ((bits >>> 6) & 1) === 1;
    modules[8][8] = ((bits >>> 7) & 1) === 1;
    modules[7][8] = ((bits >>> 8) & 1) === 1;
    for (let i = 9; i < 15; i += 1) {
      modules[14 - i][8] = ((bits >>> i) & 1) === 1;
    }

    for (let i = 0; i < 8; i += 1) {
      modules[size - 1 - i][8] = ((bits >>> i) & 1) === 1;
    }
    for (let i = 8; i < 15; i += 1) {
      modules[8][size - 15 + i] = ((bits >>> i) & 1) === 1;
    }
    modules[size - 8][8] = true;
  }

  function create(text) {
    const bytes = Array.from(new TextEncoder().encode(text));
    const version = selectVersion(bytes.length);
    const dataCodewords = makeDataCodewords(text, version);
    const eccLength = ECC_CODEWORDS_PER_BLOCK[version - 1];
    const dataBlocks = splitBlocks(dataCodewords, version);
    const eccBlocks = dataBlocks.map((block) => reedSolomonRemainder(block, eccLength));
    const codewords = interleaveBlocks(dataBlocks, eccBlocks);
    const matrix = createMatrix(17 + version * 4);

    drawFunctionPatterns(matrix, version);
    drawCodewords(matrix, codewords);

    let bestMask = 0;
    let bestModules = applyMask(matrix, 0);
    let bestPenalty = Infinity;
    for (let mask = 0; mask < 8; mask += 1) {
      const modules = applyMask(matrix, mask);
      drawFormatBits(modules, mask);
      const score = penalty(modules);
      if (score < bestPenalty) {
        bestMask = mask;
        bestModules = modules;
        bestPenalty = score;
      }
    }
    drawFormatBits(bestModules, bestMask);
    return bestModules;
  }

  function drawCanvas(modules, canvas, scale = 8) {
    const quietZone = 4;
    const moduleCount = modules.length;
    const size = (moduleCount + quietZone * 2) * scale;
    canvas.width = size;
    canvas.height = size;

    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, size, size);
    context.fillStyle = "#111827";
    for (let row = 0; row < moduleCount; row += 1) {
      for (let col = 0; col < moduleCount; col += 1) {
        if (modules[row][col]) {
          context.fillRect((col + quietZone) * scale, (row + quietZone) * scale, scale, scale);
        }
      }
    }
  }

  return {
    create,
    drawCanvas
  };
})();
