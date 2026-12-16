import SparkMD5 from "spark-md5";

/** MD5 in 4 MB chunks: NovaStar players check it after downloading. */
export async function md5Of(blob: Blob): Promise<string> {
  const spark = new SparkMD5.ArrayBuffer();
  const chunk = 4 * 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += chunk) {
    spark.append(await blob.slice(offset, offset + chunk).arrayBuffer());
  }
  return spark.end();
}
